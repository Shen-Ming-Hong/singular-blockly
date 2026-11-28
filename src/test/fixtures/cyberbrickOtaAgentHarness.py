"""Run the generated CyberBrick OTA agent under CPython and replay uploads (spec 079).

Usage: python cyberbrickOtaAgentHarness.py <agent.py> <work dir>
Prints one JSON object with the outcome of each scenario.
"""
import binascii, hashlib, json, os, sys, types

sys.modules['ubinascii'] = binascii
sys.modules['uhashlib'] = hashlib
sys.modules['ujson'] = json
sys.modules.setdefault('uos', os)

agent_path, work = sys.argv[1], sys.argv[2]
agent = types.ModuleType('cyberbrick_ota_agent')
with open(agent_path, encoding='utf-8') as source:
    exec(compile(source.read(), agent_path, 'exec'), agent.__dict__)

app = os.path.join(work, 'rc_main.py')
agent.R = app


class Conn:
    """A socket whose peer sends `chunks`, then closes (b'') or resets (OSError)."""

    def __init__(self, chunks, reset=False):
        self.chunks = list(chunks)
        self.reset = reset

    def recv(self, _n):
        if self.chunks:
            return self.chunks.pop(0)
        if self.reset:
            raise OSError(104, 'ECONNRESET')
        return b''


def upload(body, sent, reset=False):
    with open(app, 'w') as old:
        old.write('OLD PROGRAM\n')
    agent.X[0] = 0
    expected = hashlib.sha256(body).hexdigest()
    headers = {'x-singular-content-sha256': expected, 'content-length': str(len(body))}
    conn = Conn([body[i:i + 7] for i in range(0, sent, 7)], reset)
    try:
        reply = agent.U(conn, headers, b'').decode()
        status = reply.split()[1]
    except OSError:
        status = 'reset'
    with open(app) as now:
        content = now.read()
    return {
        'status': status,
        'content': content,
        'willRestart': bool(agent.X[0]),
        'leftovers': sorted(name for name in os.listdir(work) if name != 'rc_main.py'),
        'healthSha256': agent.G(app) if hasattr(agent, 'G') else None,
    }


body = b'print("new program")\nwhile True:\n    pass\n'
print(json.dumps({
    'full': upload(body, len(body)),
    'cut': upload(body, 20),
    'reset': upload(body, 20, reset=True),
    'expectedSha256': hashlib.sha256(body).hexdigest(),
}))
