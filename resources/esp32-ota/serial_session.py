"""Singular Blockly ESP32 Wi-Fi upload setup: serial session with the setup firmware.

Run with PlatformIO's own Python (it ships pyserial). The request arrives on stdin as one JSON
object so the Wi-Fi password and token never appear in the process list:

    {"port": "/dev/ttyUSB0", "timeoutSeconds": 40, "commands": [{"cmd": "hello"}, ...]}

Each command is sent as one "SBOTA <json>" line. Only the board's "SBOTA-R <json>" reply lines are
written to stdout, one per command, in order; everything else the board prints is ignored.
Protocol: specs/086-esp32-ota/contracts/esp32-ota-protocol.md
"""

import json
import sys
import time

import serial

BAUD = 115200
OPEN_RETRY_SECONDS = 10
HELLO_RETRY_SECONDS = 1.0


def fail(code):
    sys.stdout.write("SBOTA-E " + json.dumps({"error": code}) + "\n")
    sys.stdout.flush()
    sys.exit(2)


def open_port(port):
    # After flashing, a USB CDC board (ESP32-C3 Super Mini) disappears and comes back, so keep trying.
    deadline = time.monotonic() + OPEN_RETRY_SECONDS
    while True:
        try:
            handle = serial.Serial()
            handle.port = port
            handle.baudrate = BAUD
            handle.timeout = 0.2
            # Keep DTR/RTS released: on DevKit boards they drive EN and GPIO0 (reset / download mode).
            handle.dtr = False
            handle.rts = False
            handle.open()
            return handle
        except (serial.SerialException, OSError):
            if time.monotonic() >= deadline:
                fail("port")
            time.sleep(0.3)


def read_reply(handle, deadline, buffer):
    while time.monotonic() < deadline:
        chunk = handle.read(256)
        if chunk:
            buffer.extend(chunk)
        while b"\n" in buffer:
            index = buffer.index(b"\n")
            line = bytes(buffer[:index]).decode("utf-8", "replace").strip()
            del buffer[: index + 1]
            if line.startswith("SBOTA-R "):
                return line
    return None


def send(handle, command):
    # Raw UTF-8, not \uXXXX: the board only understands \" and \\ escapes, and Wi-Fi names can be Chinese.
    handle.write(("SBOTA " + json.dumps(command, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
    handle.flush()


def main():
    # Windows pipes default to the system code page (for example cp950), which breaks non-English Wi-Fi names.
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        request = json.loads(sys.stdin.read())
        port = str(request["port"])
        commands = list(request["commands"])
        timeout = float(request.get("timeoutSeconds", 40))
    except (ValueError, KeyError, TypeError):
        fail("request")

    handle = open_port(port)
    buffer = bytearray()
    deadline = time.monotonic() + timeout
    try:
        for index, command in enumerate(commands):
            if index == 0 and command.get("cmd") == "hello":
                # The board may still be booting; repeat hello until it answers.
                line = None
                while line is None and time.monotonic() < deadline:
                    send(handle, command)
                    line = read_reply(handle, min(deadline, time.monotonic() + HELLO_RETRY_SECONDS), buffer)
            else:
                send(handle, command)
                line = read_reply(handle, deadline, buffer)
            if line is None:
                fail("timeout")
            sys.stdout.write(line + "\n")
            sys.stdout.flush()
    finally:
        handle.close()


if __name__ == "__main__":
    main()
