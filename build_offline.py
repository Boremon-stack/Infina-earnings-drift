"""Generate a portable, read-only view using the same strategy and web UI."""
import json
import market
import strategy

def build():
    root=market.ROOT
    paths=root/'web'
    doc=(paths/'drift.html').read_text()
    doc=doc.replace('<link rel="stylesheet" href="/style.css">','<style>'+(paths/'style.css').read_text()+'</style>')
    first,last=doc.split('<script src="/app.js"></script>')
    overview=market.snapshot()
    overview["sessions"]=market.SESSIONS
    p=root/'Offline Research.html'
    def safe_json(v):
        return json.dumps(v,separators=(',',':'),allow_nan=False,ensure_ascii=False).replace('<','\\u003c')
    count=0
    with p.with_suffix('.partial').open('w') as out:
        out.write(first+'<script>window.snapshot={data:'+safe_json(overview)+',history:{')
        for m in overview['members']:
            s=m['symbol']
            h=strategy.history(s,overview['settings'])
            out.write(safe_json(s)+':'+safe_json(h)+',')
            count+=len(h['events'])
        out.write('}};</script><script>'+(paths/'app.js').read_text()+'</script>'+last)
    p.with_suffix('.partial').replace(p)
    print('Saved',p,'with',len(overview['members']),'equities,',count,'historical dates and',len(overview['rows']),'upcoming dates.')

if __name__=='__main__':
    build()
