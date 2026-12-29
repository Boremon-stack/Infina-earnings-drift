"""Infina local workspace. No file browsing and no external bind."""
import json
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

import market
from strategy import history
from portfolio import portfolio

PORT=8765
URL=f'http://127.0.0.1:{PORT}'
ASSETS={'/':'index.html','/drift':'drift.html','/app.js':'app.js','/style.css':'style.css'}
TYPES={'html':'text/html','css':'text/css','js':'text/javascript'}


class Handler(BaseHTTPRequestHandler):
    def send(self,data,code=200,kind='application/json'):
        if not isinstance(data,bytes):
            data=json.dumps(data,allow_nan=False).encode()
        self.send_response(code)
        self.send_header('Content-Type',kind+'; charset=utf-8')
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.end_headers()
        self.wfile.write(data)

    def handle_request(self):
        if self.headers.get('Host') not in [f'localhost:{PORT}',f'127.0.0.1:{PORT}']:
            return self.send({'error':'Local access only'},403)
        url=urlsplit(self.path)
        if self.command=='GET':
            if url.path in ASSETS:
                file=ASSETS[url.path]
                return self.send((market.ROOT/'web'/file).read_bytes(),kind=TYPES[file.split('.')[-1]])
            if url.path=='/api/overview':
                return self.send(market.snapshot())
            if url.path=='/api/status':
                return self.send(market.STATUS.copy())
            if url.path=='/api/portfolio':
                query=parse_qs(url.query)
                return self.send(portfolio(query.get('start',[''])[0],query.get('end',[''])[0]))
            if url.path=='/api/history':
                return self.send(history(parse_qs(url.query).get('symbol',[''])[0],market.settings()))
        elif self.command=='POST':
            if self.headers.get('Origin')!='http://'+self.headers['Host'] or self.headers.get_content_type()!='application/json':
                return self.send({'error':'Use the local workspace'},403)
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<2048:
                raise ValueError('Invalid request size')
            body=json.loads(self.rfile.read(size))
            if url.path=='/api/settings':
                return self.send(market.settings(body))
            if url.path=='/api/refresh':
                mode=body.get('mode')
                sym=body.get('symbol')
                if mode not in ('stock','all','universe') or (mode=='stock' and sym not in market.universe()):
                    raise ValueError('Unknown refresh request')
                market.start(mode,sym)
                return self.send(market.STATUS.copy())
        return self.send({'error':'Page not found'},404)

    def do_GET(self):
        try:
            self.handle_request()
        except (ValueError,KeyError) as e:
            self.send({'error':str(e)},400)
        except (BrokenPipeError,ConnectionResetError):
            pass
        except Exception as e:
            self.log_error('%s',e)
            self.send({'error':'Could not read the local snapshot. See Terminal for details.'},500)
    do_POST=do_GET


if __name__=='__main__':
    try:
        server=ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    except OSError as e:
        if e.errno in (48,98):
            print('Port 8765 is already in use. Check '+URL)
            if '--open' in sys.argv:
                webbrowser.open(URL)
            sys.exit(0)
        raise
    print('Infina is running at '+URL+'   •   Press Control-C to stop.',flush=True)
    if '--open' in sys.argv:
        threading.Timer(.6,lambda:webbrowser.open(URL)).start()
    if '--sync' in sys.argv:
        caps=market.read('caps',{})
        if market.read('last_sync',{}).get('at','')[:10]!=market.stamp()[:10]:
            market.start('all')
        elif not caps or len(market.read('indices',{}))<20:
            market.start('universe')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
