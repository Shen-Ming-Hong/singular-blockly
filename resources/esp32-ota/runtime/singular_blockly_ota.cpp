// Singular Blockly managed file: ESP32 Wi-Fi upload runtime.
// Singular Blockly writes this file before every build of a project that has Wi-Fi upload set up,
// and deletes it when Wi-Fi upload is cleared. Edits here are overwritten.
// It holds no Wi-Fi password or token: those live in the board's NVS (namespace "sb_ota").
// Protocol: specs/086-esp32-ota/contracts/esp32-ota-protocol.md
#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <Update.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <esp_ota_ops.h>
#include <esp_wifi.h>
#include <esp_mac.h>
#include <mbedtls/sha256.h>

#define SB_OTA_RUNTIME_VERSION "1.1.0"
#define SB_OTA_PROTOCOL_VERSION 1
#define SB_OTA_PORT 8266
#define SB_OTA_MAX_NETS 5
#define SB_OTA_VALID_AFTER_MS 30000UL
#define SB_OTA_CONNECT_WAIT_MS 10000UL
#define SB_OTA_FAST_CONNECT_WAIT_MS 6000UL

#ifndef SB_OTA_BOARD
#define SB_OTA_BOARD "esp32"
#endif

namespace {

WebServer *sbServer = nullptr;
String sbToken;
String sbDeviceId;
String sbHostName;
String sbLastSsid;
String sbAppSha;
String sbNetSsid[SB_OTA_MAX_NETS];
String sbNetPassword[SB_OTA_MAX_NETS];
int sbNetCount = 0;
volatile bool sbMarkedValid = false;
volatile bool sbPausedForRc = false;

// One upload at a time; WebServer handles one client at a time.
bool sbUploadAuthorized = false;
bool sbUploadStarted = false;
bool sbUploadFailed = false;
const char *sbUploadError = "";
size_t sbUploadBytes = 0;
String sbUploadExpectedSha;
mbedtls_sha256_context sbUploadSha;

const char *SB_HEADER_KEYS[] = {"Authorization", "X-Singular-Device-Id", "X-Singular-Content-Sha256"};

String sbHex(const uint8_t *bytes, size_t length) {
  static const char digits[] = "0123456789abcdef";
  String out;
  out.reserve(length * 2);
  for (size_t i = 0; i < length; ++i) {
    out += digits[bytes[i] >> 4];
    out += digits[bytes[i] & 0x0f];
  }
  return out;
}

String sbJsonEscape(const String &value) {
  String out;
  out.reserve(value.length() + 2);
  for (size_t i = 0; i < value.length(); ++i) {
    const char c = value[i];
    if (c == '"' || c == '\\') {
      out += '\\';
      out += c;
    } else if ((uint8_t)c < 0x20) {
      out += ' ';
    } else {
      out += c;
    }
  }
  return out;
}

// Constant-time comparison so the token cannot be guessed byte by byte from response times.
bool sbSafeEquals(const String &a, const String &b) {
  if (a.length() != b.length()) return false;
  uint8_t diff = 0;
  for (size_t i = 0; i < a.length(); ++i) diff |= (uint8_t)(a[i] ^ b[i]);
  return diff == 0;
}

void sbMarkValid() {
  if (sbMarkedValid) return;
  sbMarkedValid = true;
  esp_ota_mark_app_valid_cancel_rollback();
}

void sbSendError(int status, const char *code) {
  String body = String("{\"error\":\"") + code + "\"}";
  sbServer->sendHeader("Connection", "close");
  sbServer->send(status, "application/json", body);
}

// 401 for a missing or wrong token (same shape as the CyberBrick agent, so LAN rediscovery can spot
// candidates without sending the token); 409 when the request names another board.
bool sbCheckRequest() {
  if (sbToken.length() == 0 || !sbSafeEquals(sbServer->header("Authorization"), String("Bearer ") + sbToken)) {
    sbSendError(401, "auth");
    return false;
  }
  const String requested = sbServer->header("X-Singular-Device-Id");
  if (requested.length() > 0 && !requested.equalsIgnoreCase(sbDeviceId)) {
    sbSendError(409, "device");
    return false;
  }
  return true;
}

void sbHandleHealth() {
  if (!sbCheckRequest()) return;
  String body = "{";
  body += "\"deviceId\":\"" + sbDeviceId + "\",";
  body += "\"runtime\":\"esp32\",";
  body += "\"runtimeVersion\":\"" SB_OTA_RUNTIME_VERSION "\",";
  body += "\"protocolVersion\":" + String(SB_OTA_PROTOCOL_VERSION) + ",";
  body += "\"board\":\"" SB_OTA_BOARD "\",";
  body += "\"appSha256\":\"" + sbAppSha + "\",";
  body += "\"ipAddress\":\"" + WiFi.localIP().toString() + "\",";
  body += "\"ssid\":\"" + sbJsonEscape(WiFi.SSID()) + "\",";
  body += "\"rssi\":" + String(WiFi.RSSI()) + ",";
  // Remembered network names, board order (spec 087); passwords are never sent.
  body += "\"nets\":[";
  for (int i = 0; i < sbNetCount; ++i) {
    if (i > 0) body += ",";
    body += "\"" + sbJsonEscape(sbNetSsid[i]) + "\"";
  }
  body += "]}";
  sbServer->sendHeader("Connection", "close");
  sbServer->send(200, "application/json", body);
}

void sbHandleUploadBody() {
  HTTPRaw &raw = sbServer->raw();
  if (raw.status == RAW_START) {
    sbUploadAuthorized = sbToken.length() > 0 &&
                         sbSafeEquals(sbServer->header("Authorization"), String("Bearer ") + sbToken) &&
                         (sbServer->header("X-Singular-Device-Id").length() == 0 ||
                          sbServer->header("X-Singular-Device-Id").equalsIgnoreCase(sbDeviceId));
    sbUploadStarted = false;
    sbUploadFailed = false;
    sbUploadError = "";
    sbUploadBytes = 0;
    sbUploadExpectedSha = sbServer->header("X-Singular-Content-Sha256");
    sbUploadExpectedSha.toLowerCase();
    if (!sbUploadAuthorized) return;
    const int length = sbServer->clientContentLength();
    if (length <= 0 || sbUploadExpectedSha.length() != 64) {
      sbUploadFailed = true;
      sbUploadError = "request";
      return;
    }
    if (!Update.begin((size_t)length, U_FLASH)) {
      sbUploadFailed = true;
      sbUploadError = "size";
      return;
    }
    mbedtls_sha256_init(&sbUploadSha);
    mbedtls_sha256_starts_ret(&sbUploadSha, 0);
    sbUploadStarted = true;
  } else if (raw.status == RAW_WRITE) {
    if (!sbUploadStarted || sbUploadFailed || raw.currentSize == 0) return;
    mbedtls_sha256_update_ret(&sbUploadSha, raw.buf, raw.currentSize);
    if (Update.write(raw.buf, raw.currentSize) != raw.currentSize) {
      sbUploadFailed = true;
      sbUploadError = "write";
      Update.abort();
      return;
    }
    sbUploadBytes += raw.currentSize;
  } else if (raw.status == RAW_END) {
    if (!sbUploadStarted || sbUploadFailed) return;
    uint8_t digest[32];
    mbedtls_sha256_finish_ret(&sbUploadSha, digest);
    mbedtls_sha256_free(&sbUploadSha);
    const String actual = sbHex(digest, sizeof(digest));
    if (!sbSafeEquals(actual, sbUploadExpectedSha)) {
      // Never switch the boot partition to an image that does not match what the computer sent.
      Update.abort();
      sbUploadFailed = true;
      sbUploadError = "sha256";
      return;
    }
    if (!Update.end(true)) {
      sbUploadFailed = true;
      sbUploadError = "write";
      return;
    }
    Preferences prefs;
    if (prefs.begin("sb_ota", false)) {
      prefs.putString("app_sha", actual);
      const esp_partition_t *next = esp_ota_get_next_update_partition(NULL);
      prefs.putString("app_part", next ? next->label : "");
      prefs.end();
    }
  } else if (raw.status == RAW_ABORTED) {
    if (sbUploadStarted) Update.abort();
    sbUploadStarted = false;
    sbUploadFailed = true;
    sbUploadError = "aborted";
  }
}

void sbHandleUploadDone() {
  if (!sbUploadAuthorized) {
    sbCheckRequest();
    return;
  }
  if (sbUploadFailed || !sbUploadStarted) {
    const char *code = sbUploadError[0] ? sbUploadError : "request";
    const int status = strcmp(code, "sha256") == 0 ? 422 : strcmp(code, "size") == 0 ? 413 : strcmp(code, "request") == 0 ? 400 : 500;
    sbSendError(status, code);
    return;
  }
  String body = "{\"ok\":true,\"bytesWritten\":" + String((unsigned long)sbUploadBytes) + ",\"contentSha256\":\"" + sbUploadExpectedSha + "\"}";
  sbServer->sendHeader("Connection", "close");
  sbServer->send(200, "application/json", body);
  delay(300);
  ESP.restart();
}

void sbHandleReset() {
  if (!sbCheckRequest()) return;
  sbServer->sendHeader("Connection", "close");
  sbServer->send(200, "application/json", "{\"ok\":true}");
  delay(300);
  ESP.restart();
}

void sbLoadConfig() {
  uint8_t mac[6] = {0};
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  sbDeviceId = sbHex(mac, sizeof(mac));
  sbHostName = "sb-esp32-" + sbDeviceId.substring(6);

  Preferences prefs;
  if (!prefs.begin("sb_ota", true)) return;
  sbToken = prefs.getString("tok", "");
  sbLastSsid = prefs.getString("last", "");
  sbNetCount = 0;
  for (int i = 0; i < SB_OTA_MAX_NETS; ++i) {
    const String ssid = prefs.getString((String("s") + i).c_str(), "");
    if (ssid.length() == 0) continue;
    sbNetSsid[sbNetCount] = ssid;
    sbNetPassword[sbNetCount] = prefs.getString((String("p") + i).c_str(), "");
    ++sbNetCount;
  }
  // Report the uploaded image's hash only while that image is the one running.
  const String appPart = prefs.getString("app_part", "");
  const esp_partition_t *running = esp_ota_get_running_partition();
  if (running && appPart.length() > 0 && appPart == running->label) {
    sbAppSha = prefs.getString("app_sha", "");
  }
  prefs.end();
}

// Try remembered networks in order, only those in range; fall back to all when the scan fails.
// Written only when the joined network changes, so a board that stays put never rewrites flash.
void sbRememberLastSsid(const String &ssid) {
  if (ssid == sbLastSsid) return;
  Preferences prefs;
  if (prefs.begin("sb_ota", false)) {
    prefs.putString("last", ssid);
    prefs.end();
    sbLastSsid = ssid;
  }
}

bool sbConnectWifi() {
  if (WiFi.status() == WL_CONNECTED) return true;
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(sbHostName.c_str());
  // Fast path after an upload restart: join the newest remembered network directly; scanning first
  // costs a few seconds before the board answers again. Fall back to scanning all remembered networks.
  // Prefer the network the board last joined (a board moved to its second network does not wait on the first).
  int first = 0;
  for (int i = 0; i < sbNetCount; ++i) {
    if (sbNetSsid[i] == sbLastSsid) first = i;
  }
  if (sbNetCount > 0) {
    WiFi.begin(sbNetSsid[first].c_str(), sbNetPassword[first].c_str());
    const unsigned long started = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - started < SB_OTA_FAST_CONNECT_WAIT_MS) {
      vTaskDelay(pdMS_TO_TICKS(100));
    }
    if (WiFi.status() == WL_CONNECTED) {
      sbRememberLastSsid(sbNetSsid[first]);
      return true;
    }
  }
  const int found = WiFi.scanNetworks(false, false);
  for (int i = 0; i < sbNetCount; ++i) {
    bool inRange = found <= 0;
    for (int j = 0; j < found && !inRange; ++j) inRange = WiFi.SSID(j) == sbNetSsid[i];
    if (!inRange) continue;
    WiFi.begin(sbNetSsid[i].c_str(), sbNetPassword[i].c_str());
    const unsigned long started = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - started < SB_OTA_CONNECT_WAIT_MS) {
      vTaskDelay(pdMS_TO_TICKS(100));
    }
    if (WiFi.status() == WL_CONNECTED) {
      sbRememberLastSsid(sbNetSsid[i]);
      break;
    }
  }
  WiFi.scanDelete();
  return WiFi.status() == WL_CONNECTED;
}

void sbOtaTask(void *) {
  const unsigned long started = millis();
  sbLoadConfig();
  if (sbToken.length() == 0 || sbNetCount == 0) {
    sbMarkValid();
    vTaskDelete(NULL);
    return;
  }
  WiFi.setAutoReconnect(true);
  bool serverStarted = false;
  for (;;) {
    if (!serverStarted && !sbPausedForRc && sbConnectWifi()) {
      sbServer = new WebServer(SB_OTA_PORT);
      sbServer->collectHeaders(SB_HEADER_KEYS, sizeof(SB_HEADER_KEYS) / sizeof(SB_HEADER_KEYS[0]));
      sbServer->on("/api/v1/health", HTTP_GET, sbHandleHealth);
      sbServer->on("/api/v1/upload", HTTP_POST, sbHandleUploadDone, sbHandleUploadBody);
      sbServer->on("/api/v1/reset", HTTP_POST, sbHandleReset);
      sbServer->begin();
      if (MDNS.begin(sbHostName.c_str())) {
        MDNS.addService("singular-ota", "tcp", SB_OTA_PORT);
      }
      serverStarted = true;
      sbMarkValid();
      Serial.printf("[Singular Blockly] Wi-Fi upload ready at %s\n", WiFi.localIP().toString().c_str());
    }
    if (!sbMarkedValid && millis() - started >= SB_OTA_VALID_AFTER_MS) {
      // Not on a known network (for example at home): the program itself still runs fine.
      sbMarkValid();
    }
    if (serverStarted) {
      sbServer->handleClient();
      vTaskDelay(pdMS_TO_TICKS(5));
    } else {
      vTaskDelay(pdMS_TO_TICKS(sbPausedForRc ? 1000 : 5000));
    }
  }
}

}  // namespace

// The core marks a fresh OTA image valid at boot unless this returns true; we mark it valid ourselves
// once the upload service is reachable (or after 30 s), so an image that crashes at boot rolls back.
extern "C" bool verifyRollbackLater() { return true; }

// Called by the Arduino core after NVS is ready and before setup(), so uploads work even when the
// student's setup() or loop() blocks.
extern "C" void initVariant() {
  xTaskCreate(sbOtaTask, "sb_ota", 8192, NULL, 1, NULL);
}

// RC (ESP-NOW) blocks ask before dropping Wi-Fi. Keep Wi-Fi only when the access point already uses
// the RC channel; otherwise RC wins and Wi-Fi upload pauses for this run (spec 086, like spec 062).
extern "C" bool _sbOtaKeepWifiForRc(uint8_t channel) {
  if (WiFi.status() == WL_CONNECTED) {
    uint8_t primary = 0;
    wifi_second_chan_t second = WIFI_SECOND_CHAN_NONE;
    if (esp_wifi_get_channel(&primary, &second) == ESP_OK && primary == channel) {
      return true;
    }
    Serial.printf("[Singular Blockly] Wi-Fi upload paused: RC channel %u, Wi-Fi channel %u\n", channel, primary);
  }
  sbPausedForRc = true;
  return false;
}
