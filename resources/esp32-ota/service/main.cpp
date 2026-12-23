// Singular Blockly ESP32 Wi-Fi upload setup firmware.
// Flashed over USB only while setting up or clearing Wi-Fi upload, then replaced by the student's
// program. It takes one-line JSON commands on the serial port and stores Wi-Fi networks and the
// upload token in NVS (namespace "sb_ota"). Replies never echo a password or the token.
// Protocol: specs/086-esp32-ota/contracts/esp32-ota-protocol.md
#include <Arduino.h>
#include <WiFi.h>
#include <Preferences.h>
#include <esp_mac.h>

#define SB_SERVICE_VERSION "1.1.2"
#define SB_MAX_NETS 5
#define SB_LINE_MAX 2048
#define SB_CONNECT_WAIT_MS 15000UL

#ifndef SB_OTA_BOARD
#define SB_OTA_BOARD "esp32"
#endif

static String sbLine;

static String sbHex(const uint8_t *bytes, size_t length) {
  static const char digits[] = "0123456789abcdef";
  String out;
  for (size_t i = 0; i < length; ++i) {
    out += digits[bytes[i] >> 4];
    out += digits[bytes[i] & 0x0f];
  }
  return out;
}

static String sbDeviceId() {
  uint8_t mac[6] = {0};
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  return sbHex(mac, sizeof(mac));
}

static String sbEscape(const String &value) {
  String out;
  for (size_t i = 0; i < value.length(); ++i) {
    const char c = value[i];
    if (c == '"' || c == '\\') {
      out += '\\';
      out += c;
    } else if ((uint8_t)c >= 0x20) {
      out += c;
    }
  }
  return out;
}

static void sbReply(const String &json) {
  Serial.print("SBOTA-R ");
  Serial.println(json);
  Serial.flush();
}

// Minimal JSON reader for the fixed command shapes the extension sends: finds "key":"value" starting
// at `from`, handles \" and \\ escapes. Returns false when the key is missing.
static bool sbReadString(const String &json, const char *key, String &out, int from = 0, int *endAt = nullptr) {
  const String needle = String("\"") + key + "\":\"";
  const int start = json.indexOf(needle, from);
  if (start < 0) return false;
  out = "";
  for (int i = start + needle.length(); i < (int)json.length(); ++i) {
    const char c = json[i];
    if (c == '\\' && i + 1 < (int)json.length()) {
      out += json[++i];
    } else if (c == '"') {
      if (endAt) *endAt = i + 1;
      return true;
    } else {
      out += c;
    }
  }
  return false;
}

static bool sbHasConfig() {
  Preferences prefs;
  if (!prefs.begin("sb_ota", true)) return false;
  const bool has = prefs.getString("tok", "").length() > 0 && prefs.getString("s0", "").length() > 0;
  prefs.end();
  return has;
}

// Networks already on the board, in their stored order (spec 087). Names and passwords stay paired.
static int sbLoadNets(String ssids[], String passwords[]) {
  Preferences prefs;
  if (!prefs.begin("sb_ota", true)) return 0;
  int count = 0;
  for (int i = 0; i < SB_MAX_NETS; ++i) {
    const String ssid = prefs.getString((String("s") + i).c_str(), "");
    if (ssid.length() == 0) continue;
    ssids[count] = ssid;
    passwords[count] = prefs.getString((String("p") + i).c_str(), "");
    ++count;
  }
  prefs.end();
  return count;
}

// JSON array of network names only; passwords never leave the board.
static String sbNetsJson(const String ssids[], int count) {
  String json = "[";
  for (int i = 0; i < count; ++i) {
    if (i > 0) json += ",";
    json += "\"" + sbEscape(ssids[i]) + "\"";
  }
  return json + "]";
}

static void sbHello() {
  String ssids[SB_MAX_NETS];
  String passwords[SB_MAX_NETS];
  const int count = sbLoadNets(ssids, passwords);
  sbReply(String("{\"ok\":true,\"deviceId\":\"") + sbDeviceId() + "\",\"board\":\"" SB_OTA_BOARD "\",\"service\":\"" SB_SERVICE_VERSION "\",\"hasConfig\":" + (sbHasConfig() ? "true" : "false") + ",\"nets\":" + sbNetsJson(ssids, count) + "}");
}

static void sbScan() {
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  const int found = WiFi.scanNetworks(false, false);
  String json = "{\"ok\":true,\"networks\":[";
  for (int i = 0; i < found && i < 30; ++i) {
    if (WiFi.SSID(i).length() == 0) continue;
    if (!json.endsWith("[")) json += ",";
    json += "{\"ssid\":\"" + sbEscape(WiFi.SSID(i)) + "\",\"rssi\":" + String(WiFi.RSSI(i)) + ",\"secure\":" + (WiFi.encryptionType(i) == WIFI_AUTH_OPEN ? "false" : "true") + "}";
  }
  json += "]}";
  WiFi.scanDelete();
  sbReply(json);
}

// Add networks without losing the ones already on the board (spec 087): the new ones go first, a
// network with the same name is updated, `replace` names one to drop. When the result would hold
// more than SB_MAX_NETS the board answers "full" and writes nothing, so nothing is dropped silently.
static void sbProvision(const String &json) {
  String token;
  if (!sbReadString(json, "token", token) || token.length() < 32) {
    sbReply("{\"ok\":false,\"error\":\"request\"}");
    return;
  }
  String ssids[SB_MAX_NETS];
  String passwords[SB_MAX_NETS];
  int count = 0;
  int cursor = json.indexOf("\"nets\"");
  while (cursor >= 0 && count < SB_MAX_NETS) {
    String ssid;
    String password;
    int afterSsid = 0;
    if (!sbReadString(json, "ssid", ssid, cursor, &afterSsid)) break;
    int afterPassword = afterSsid;
    sbReadString(json, "password", password, afterSsid, &afterPassword);
    if (ssid.length() > 0 && ssid.length() <= 32 && password.length() <= 63) {
      ssids[count] = ssid;
      passwords[count] = password;
      ++count;
    }
    cursor = afterPassword;
  }
  if (count == 0) {
    sbReply("{\"ok\":false,\"error\":\"request\"}");
    return;
  }
  String replace;
  sbReadString(json, "replace", replace);
  // "remembered": join a network the board already has; its password never leaves the board.
  const bool remembered = json.indexOf("\"remembered\":true") >= 0;

  String oldSsids[SB_MAX_NETS];
  String oldPasswords[SB_MAX_NETS];
  const int oldCount = sbLoadNets(oldSsids, oldPasswords);
  if (remembered) {
    int stored = -1;
    for (int i = 0; i < oldCount; ++i) {
      if (oldSsids[i] == ssids[0]) stored = i;
    }
    if (count != 1 || stored < 0) {
      sbReply("{\"ok\":false,\"error\":\"unknown\",\"nets\":" + sbNetsJson(oldSsids, oldCount) + "}");
      return;
    }
    passwords[0] = oldPasswords[stored];
  }
  for (int i = 0; i < oldCount; ++i) {
    bool keep = oldSsids[i] != replace;
    for (int j = 0; j < count && keep; ++j) keep = oldSsids[i] != ssids[j];
    if (!keep) continue;
    if (count >= SB_MAX_NETS) {
      sbReply("{\"ok\":false,\"error\":\"full\",\"nets\":" + sbNetsJson(oldSsids, oldCount) + "}");
      return;
    }
    ssids[count] = oldSsids[i];
    passwords[count] = oldPasswords[i];
    ++count;
  }

  Preferences prefs;
  if (!prefs.begin("sb_ota", false)) {
    sbReply("{\"ok\":false,\"error\":\"storage\"}");
    return;
  }
  // Picking a remembered network makes it the preferred one even when it is out of range right now.
  const String last = remembered ? ssids[0] : prefs.getString("last", "");
  prefs.clear();
  prefs.putString("tok", token);
  if (last.length() > 0) prefs.putString("last", last);
  for (int i = 0; i < count; ++i) {
    prefs.putString((String("s") + i).c_str(), ssids[i]);
    prefs.putString((String("p") + i).c_str(), passwords[i]);
  }
  prefs.end();
  const String nets = sbNetsJson(ssids, count);

  // Check the first network that answers, so the extension can remember the board's IP. The new network
  // is tried first; once it answers it also becomes the one the runtime joins next, even while an older
  // remembered network is still in range (like phones and laptops: the last network you joined wins).
  WiFi.mode(WIFI_STA);
  const int tries = remembered ? 1 : count;
  for (int i = 0; i < tries; ++i) {
    WiFi.begin(ssids[i].c_str(), passwords[i].c_str());
    const unsigned long started = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - started < SB_CONNECT_WAIT_MS / tries + 3000) {
      delay(100);
    }
    if (WiFi.status() == WL_CONNECTED) {
      if (ssids[i] != last && prefs.begin("sb_ota", false)) {
        prefs.putString("last", ssids[i]);
        prefs.end();
      }
      sbReply(String("{\"ok\":true,\"ip\":\"") + WiFi.localIP().toString() + "\",\"ssid\":\"" + sbEscape(WiFi.SSID()) + "\",\"rssi\":" + String(WiFi.RSSI()) + ",\"nets\":" + nets + "}");
      WiFi.disconnect();
      return;
    }
    WiFi.disconnect();
  }
  sbReply("{\"ok\":false,\"error\":\"wifi\",\"nets\":" + nets + "}");
}

static void sbClear() {
  Preferences prefs;
  if (prefs.begin("sb_ota", false)) {
    prefs.clear();
    prefs.end();
  }
  sbReply("{\"ok\":true}");
}

static void sbHandleLine(const String &line) {
  if (!line.startsWith("SBOTA ")) return;
  const String json = line.substring(6);
  String cmd;
  if (!sbReadString(json, "cmd", cmd)) {
    sbReply("{\"ok\":false,\"error\":\"request\"}");
  } else if (cmd == "hello") {
    sbHello();
  } else if (cmd == "scan") {
    sbScan();
  } else if (cmd == "provision") {
    sbProvision(json);
  } else if (cmd == "clear") {
    sbClear();
  } else {
    sbReply("{\"ok\":false,\"error\":\"command\"}");
  }
}

void setup() {
  Serial.begin(115200);
  sbLine.reserve(SB_LINE_MAX);
}

void loop() {
  while (Serial.available() > 0) {
    const char c = (char)Serial.read();
    if (c == '\n') {
      sbLine.trim();
      sbHandleLine(sbLine);
      sbLine = "";
    } else if (sbLine.length() < SB_LINE_MAX) {
      sbLine += c;
    }
  }
  delay(2);
}
