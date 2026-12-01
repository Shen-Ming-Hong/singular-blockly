"""Run the generated CyberBrick OTA agent's Wi-Fi connect under CPython (spec 081, step 2).

Usage: python cyberbrickOtaAgentWifiHarness.py <agent.py> <scenario.json>
scenario: {"config": {...}, "visible": [ssid...], "accepts": {ssid: password}, "scanFails": bool}
Prints one JSON object: the IP C() returned, the SSIDs it tried in order, the hostname it set,
and what the health answer's Wi-Fi fields (Q()) report before and after connecting (spec 081 T034).
"""
import binascii, hashlib, json, sys, types

sys.modules['ubinascii'] = binascii
sys.modules['uhashlib'] = hashlib
sys.modules['ujson'] = json

agent_path, scenario_path = sys.argv[1], sys.argv[2]
with open(scenario_path, encoding='utf-8') as f:
    scenario = json.load(f)

config = types.ModuleType('cyberbrick_ota_config')
for key, value in scenario['config'].items():
    setattr(config, key, [tuple(item) for item in value] if key == 'NETS' else value)
sys.modules['cyberbrick_ota_config'] = config

tried = []
state = {'hostname': None, 'connected': None}


class WLAN:
    def __init__(self, _iface):
        pass

    def active(self, *_args):
        return True

    def isconnected(self):
        return state['connected'] is not None

    def ifconfig(self):
        return ('192.168.0.174', '255.255.255.0', '192.168.0.1', '8.8.8.8')

    def scan(self):
        if scenario.get('scanFails'):
            raise OSError('scan failed')
        return [(ssid.encode(), b'', 1, -50, 3, False) for ssid in scenario['visible']]

    def connect(self, ssid, password):
        tried.append(ssid)
        if scenario['accepts'].get(ssid) == password and ssid in scenario['visible']:
            state['connected'] = ssid

    def disconnect(self):
        state['connected'] = None

    def config(self, key):
        if key == 'essid':
            return state['connected'] or ''
        raise ValueError(key)

    def status(self, key=None):
        if key == 'rssi':
            return -57
        return 0


network = types.ModuleType('network')
network.STA_IF = 0
network.WLAN = WLAN


def hostname(name=None):
    state['hostname'] = name


network.hostname = hostname
sys.modules['network'] = network
fake_time = types.ModuleType('time')
fake_time.sleep = lambda _s: None
sys.modules['time'] = fake_time

agent = types.ModuleType('cyberbrick_ota_agent')
with open(agent_path, encoding='utf-8') as source:
    exec(compile(source.read(), agent_path, 'exec'), agent.__dict__)

before = list(agent.Q())
ip = agent.C()
print(json.dumps({'ip': ip, 'tried': tried, 'hostname': state['hostname'], 'connected': state['connected'], 'wifiBefore': before, 'wifiAfter': list(agent.Q())}))
