"""Read-only seed, atomic network snapshots and Yahoo earnings evidence."""
import csv
import io
import json
import math
import re
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import numpy as np
from functools import lru_cache

ROOT = Path(__file__).resolve().parent
SEED = ROOT / 'data/seed'
CACHE = ROOT / 'data/cache'
CACHE.mkdir(exist_ok=True, parents=True)
IST = timezone(timedelta(hours=5, minutes=30))
INDEX = 'https://www.niftyindices.com'
ARCHIVE = 'https://nsearchives.nseindia.com/content/indices/'
NAMES = ['Auto','Bank','Capital Goods','Cement','Chemicals','Construction','Consumer Durables',
         'Consumer Services','Financial Services','FMCG','Healthcare','IT','Media','Metal',
         'Oil & Gas','Pharma','Power','Realty','Telecommunications','Retail']
SLUGS = ['auto','bank','capitalgoods','cement','chemicals','construction','consumerdurables',
         'consumerservices','finservice','fmcg','healthcare','it','media','metal','oilgas',
         'pharma','power','realty','telecommunications','retail']
DEFAULTS = dict(beat=5, gap=3, mode='fixed', fixed=7, multiple=3)
LOCK = threading.RLock()
STATUS = {'running':False, 'phase':'Local snapshot', 'done':0, 'total':0, 'errors':0}
SEED_TIME = (SEED/'fetched_at.txt').read_text().strip()[:19]


def now():
    return datetime.now(IST)


def stamp():
    return now().strftime('%Y-%m-%d %H:%M:%S')


def number(v):
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def read(key, default=None):
    p = CACHE / (key + '.json')
    return json.loads(p.read_text()) if p.exists() else default


def write(key, value):
    p = CACHE / (key + '.json')
    with LOCK:
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix('.tmp')
        tmp.write_text(json.dumps(value, allow_nan=False, separators=(',',':')))
        tmp.replace(p)


def settings(new=None):
    if new is None:
        return read('settings', DEFAULTS)
    out = {}
    for k in ['beat','gap','fixed','multiple']:
        v = number(new.get(k))
        if v is None or v < (0.01 if k in ['fixed','multiple'] else 0) or v > (6 if k=='multiple' else 10000):
            raise ValueError('Invalid value for '+k)
        out[k] = v
    if new.get('mode') not in ['fixed','risk']:
        raise ValueError('Choose one target mode')
    out['mode'] = new['mode']
    write('settings',out)
    return out


def seed_events():
    groups = defaultdict(list)
    with (SEED/'earnings_dates.csv').open() as f:
        for row in csv.DictReader(f):
            dt = datetime.strptime(row['ts_utc'], '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
            groups[row['symbol']].append(dict(time=dt.astimezone(IST).strftime('%Y-%m-%d %H:%M'),
                estimate=number(row['eps_est']), actual=number(row['eps_rep']), providerPct=number(row['surprise_pct'])))
    return groups


SEED_UNI = {r['symbol']:r for r in csv.DictReader((SEED/'universe.csv').open())}
EVENTS = seed_events()
with np.load(SEED/'prices.npz', allow_pickle=False) as z:
    PANEL = z['data']
    DATES = z['dates'].tolist()
    COLS = z['tickers'].tolist()
    FIELDS = z['fields'].tolist()
VALID_DAYS = [d for i,d in enumerate(DATES)
              if np.isfinite(PANEL[FIELDS.index('Close'),i,:]).sum()>=20]
SESSIONS = sorted(set(VALID_DAYS + read('sessions',[])))


def bars_for(sym):
    saved = read('prices/'+sym)
    if saved:
        return saved
    bars = {}
    if sym+'.NS' in COLS:
        a = PANEL[:, :, COLS.index(sym+'.NS')]
        for d,(o,h,l,c,v) in zip(DATES,a[[FIELDS.index(f) for f in ('Open','High','Low','Close','Volume')]].T.tolist()):
            if v>0 and 0<l<=min(o,c)<=max(o,c)<=h:
                bars[d]=[round(n,2) for n in (o,h,l,c)]
    return dict(at=SEED_TIME,bars=bars)


def universe():
    return read('universe',SEED_UNI)


def group(s, r):
    industry = r['industry']
    if industry=='Financial Services' and re.search(r'\bbank\b',r['name'],re.I):
        return 'Bank'
    if s in 'DMART FIRSTCRY LENSKART MEESHO NYKAA TRENT VMM'.split():
        return 'Retail'
    if industry=='Healthcare' and re.search(r'pharm|laboratories|drug|lupin|cipla|biocon|abbott|zydus',r['name'],re.I):
        return 'Pharma'
    return {'Automobile and Auto Components':'Auto','Fast Moving Consumer Goods':'FMCG',
            'Metals & Mining':'Metal','Media Entertainment & Publication':'Media',
            'Telecommunication':'Telecommunications','Information Technology':'IT',
            'Construction Materials':'Cement','Oil Gas & Consumable Fuels':'Oil & Gas'}.get(industry,industry)


def age_days(at):
    return (now().date()-datetime.fromisoformat(at[:10]).date()).days


def stocks():
    caps = read('caps',{})
    indices = read('indices',{})
    out = {}
    for s,r in universe().items():
        cap = caps.get(s,{})
        val = cap.get('cr')
        fresh = val is not None and 0<=age_days(cap['at'])<=7 and age_days(r['as_of'])<=7
        state = ('Eligible' if val>=10000 else 'Excluded') if fresh else 'Pending'
        indices_found = [k for k,v in indices.items() if age_days(v['at'])<=7 and s in v['symbols']]
        out[s] = dict(symbol=s, name=r['name'], industry=r['industry'], group=group(s,r),
                      indices=indices_found,cap=val,capAt=cap.get('at'),status=state,asOf=r['as_of'])
    return out


def events_for(s):
    return read('events/'+s,dict(at=SEED_TIME,rows=EVENTS.get(s,[])))


def latest_price_fetch():
    latest = SEED_TIME
    # Price snapshots write their fetch timestamp before the potentially large bar payload.
    for kind in ('prices', 'intraday'):
        for path in (CACHE / kind).glob('*.json'):
            try:
                with path.open() as f:
                    prefix = f.read(160)
                match = re.search(r'"at"\s*:\s*"(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})"', prefix)
                if match:
                    latest = max(latest, match.group(1))
            except (OSError, UnicodeError):
                continue
    return latest


def snapshot():
    members=stocks()
    rows=[]
    coverage=0
    today=stamp()[:10]
    saved_indices=read('indices',{})
    latest=max([SEED_TIME,latest_price_fetch()]+[m['capAt'] for m in members.values() if m.get('capAt')]+
               [v['at'] for v in saved_indices.values() if v.get('at')])
    for s,m in members.items():
        if m['status']=='Excluded':
            continue
        data=events_for(s)
        latest=max(latest,data.get('at') or SEED_TIME)
        coverage+=bool(data['rows'])
        seen=set()
        for e in data['rows']:
            day=e['time'][:10]
            if day>=today and e['actual'] is None and day not in seen:
                rows.append(dict(symbol=s,time=e['time'],estimate=e['estimate'],at=data['at']))
                seen.add(day)
    return dict(members=[v for v in members.values() if v['status']!='Excluded'],
                excluded=sum(v['status']=='Excluded' for v in members.values()),coverage=coverage,
                rows=sorted(rows,key=lambda r:(r['time'],r['symbol'])), today=today,
                indices={k:v['at'] for k,v in saved_indices.items() if age_days(v['at'])<=7},names=NAMES,lastDataUpdated=latest,
                defaults=DEFAULTS,settings=settings(),status=STATUS.copy(),seed=SEED_TIME)


def download(url):
    from curl_cffi import requests
    if urlsplit(url).hostname not in ('nsearchives.nseindia.com','www.niftyindices.com','niftyindices.com'):
        raise ValueError('Unexpected index host')
    r=requests.get(url, impersonate='chrome',timeout=12)
    r.raise_for_status()
    return r.content.decode('utf-8-sig','replace')


def constituents(url, minimum=4):
    raw=download(url)
    result={}
    for record in csv.DictReader(io.StringIO(raw)):
        row={k.strip():str(v).strip() for k,v in record.items() if k}
        s=row.get('Symbol','')
        if row.get('Series','EQ')=='EQ' and re.fullmatch(r'[A-Za-z0-9&_.-]+',s):
            result[s]=dict(symbol=s,name=row['Company Name'],industry=row['Industry'],
                           isin=row.get('ISIN Code'),as_of=stamp()[:10])
    if len(result)<minimum:
        raise ValueError('Incomplete NSE constituent file')
    return result


def fetch_index(pair):
    name,slug=pair
    possible=[ARCHIVE+'ind_nifty'+slug+'list.csv']
    if name=='Financial Services':
        possible.insert(0,ARCHIVE+'ind_niftyfinancelist.csv')
    try:
        from bs4 import BeautifulSoup
        page=INDEX+'/indices/equity/sectoral-indices/nifty-'+name.lower().replace(' & ','-and-').replace(' ','-')
        index_page=BeautifulSoup(download(page),'html.parser')
        heading=index_page.find('h1')
        if heading and name.split()[0].lower() not in heading.get_text().lower():
            raise ValueError('Different sector page')
        for a in index_page.select('a[href]'):
            href=a['href']
            if '.csv' in href.lower() and 'constituent' in a.get_text(' ',strip=True).lower() and slug[:3] in href.lower():
                possible.insert(0,urljoin(page,href))
    except Exception:
        pass
    possible.append(INDEX+'/IndexConstituent/ind_nifty'+slug+'list.csv')
    for url in dict.fromkeys(possible):
        try:
            vals=constituents(url)
            if len(vals)>150:
                continue
            with LOCK:
                saved=read('indices',{})
                saved[name]=dict(at=stamp(),symbols=list(vals),url=url)
                write('indices',saved)
            return
        except Exception:
            continue
    raise ValueError('No constituent CSV for '+name)


def save_caps(quotes):
    with LOCK:
        caps=read('caps',{})
        for q in quotes:
            val=number(q.get('marketCap'))
            symbol=q.get('symbol','')
            if val and val>0 and symbol.endswith('.NS') and q.get('currency')=='INR':
                caps[symbol[:-3]]=dict(cr=val/1e7,at=stamp(),marketTime=q.get('regularMarketTime'))
        write('caps',caps)


def screen_caps():
    import yfinance as yf
    query=yf.EquityQuery('eq',['exchange','NSI'])
    for offset in range(0,2000,250):
        res=yf.screen(query,size=250,offset=offset,sortField='intradaymarketcap',sortAsc=False)
        quotes=res.get('quotes',[])
        if not quotes and offset==0:
            raise ValueError('Yahoo sent no market caps')
        save_caps(quotes)
        if len(quotes)<250:
            break


def update_events(s,ticker):
    frame=ticker.get_earnings_dates(limit=100)
    if frame is None or frame.empty or not {'EPS Estimate','Reported EPS'}.issubset(frame.columns):
        raise ValueError('No earnings calendar for '+s)
    rows=[]
    for dt,r in frame.iterrows():
        if str(r.get('Event Type','Earnings')).lower() in ['call','meeting','1','11']:
            continue
        dt=dt.tz_convert(IST) if dt.tzinfo else dt.tz_localize(IST)
        rows.append(dict(time=dt.strftime('%Y-%m-%d %H:%M'),estimate=number(r['EPS Estimate']),
                         actual=number(r['Reported EPS']),providerPct=number(r.get('Surprise(%)'))))
    if not rows:
        raise ValueError('Empty earnings data')
    at=stamp()
    old=events_for(s)
    if len(old['rows'])>10 and len(rows)<len(old['rows'])-3:
        raise ValueError('Truncated earnings response for '+s)
    # Save every calendar pull, including revisions. Never backdate a new estimate.
    write('archive/'+s+'/'+at.replace(':','-'),dict(at=at,rows=rows,raw=json.loads(frame.to_json(orient='split',date_format='iso'))))
    write('events/'+s,dict(at=at,rows=rows))


def prior_estimates(s):
    past={}
    def take(data):
        for row in data['rows']:
            d=row['time'][:10]
            if d>data['at'][:10] and row['estimate'] is not None and row['actual'] is None:
                past[d]=(row['estimate'],data['at'])
    take(dict(rows=EVENTS.get(s,[]),at=SEED_TIME))
    for p in sorted((CACHE/'archive'/s).glob('*.json')):
        take(json.loads(p.read_text()))
    return past


def clean_bars(frame, intraday=False):
    if frame is None or frame.empty:
        raise ValueError('No price data')
    result={}
    current=now()
    for t,(o,h,l,c,v) in zip(frame.index,frame[['Open','High','Low','Close','Volume']].values.tolist()):
        if t.tzinfo:
            t=t.tz_convert(IST)
        if t.date()>current.date() or (t.date()==current.date() and current.hour<16):
            continue
        if v>0 and 0<l<=min(o,c)<=max(o,c)<=h and math.isfinite(h):
            result[t.strftime('%Y-%m-%d %H:%M' if intraday else '%Y-%m-%d')]=[round(x,2) for x in (o,h,l,c)]
    if not result:
        raise ValueError('No complete price bars')
    return result


def update_sessions():
    global SESSIONS
    import yfinance as yf
    frame=yf.Ticker('^NSEI').history(start='2014-01-01',auto_adjust=False,actions=False)
    days=[t.strftime('%Y-%m-%d') for t in frame['Close'].dropna().index
          if t.date()<now().date() or (t.date()==now().date() and now().hour>=16)]
    if len(days)<2000:
        raise ValueError('Incomplete NSE calendar')
    SESSIONS=sorted(set(SESSIONS+days))
    write('sessions',SESSIONS)


def update_prices(s,ticker):
    bars=clean_bars(ticker.history(start='2014-01-01',auto_adjust=False,actions=False))
    old=bars_for(s)['bars']
    if old and (len(bars)<len(old)*.95 or max(bars)<max(old)):
        raise ValueError('Truncated daily data for '+s)
    write('prices/'+s,dict(at=stamp(),bars=bars))


def update_minutes(s,ticker):
    bars=clean_bars(ticker.history(start=(now().date()-timedelta(days=59)).isoformat(),
                                    interval='5m',auto_adjust=False,actions=False),True)
    old=read('intraday/'+s,dict(bars={}))['bars']
    old.update(bars)
    write('intraday/'+s,dict(at=stamp(),bars=old))


def safe(fn,*args):
    try:
        fn(*args)
        return True
    except Exception as exc:
        with LOCK:
            STATUS['errors']+=1
            STATUS['lastError']=fn.__name__+' · '+str(exc)[:110]
        return False


def update_symbol(s,full=True):
    import yfinance as yf
    ticker=yf.Ticker(s+'.NS')
    def quote():
        q=ticker.get_info()
        if not q.get('marketCap') or q.get('currency')!='INR':
            raise ValueError('Market cap unavailable for '+s)
        save_caps([dict(q,symbol=s+'.NS')])
    cap=read('caps',{}).get(s)
    if not cap or age_days(cap['at'])>0:
        safe(quote)
    if full and stocks()[s]['status']!='Excluded':
        safe(update_events,s,ticker)
        safe(update_prices,s,ticker)
        safe(update_minutes,s,ticker)
    with LOCK:
        STATUS['done']+=1
    time.sleep(.35)


@lru_cache(maxsize=1)
def configure_yahoo():
    import yfinance as yf
    yf.set_tz_cache_location(str(CACHE/'yahoo'))


def sync(mode,sym):
    try:
        configure_yahoo()
        if mode=='stock':
            STATUS.update(phase='Refreshing '+sym,total=1)
            safe(update_sessions)
            update_symbol(sym)
            return
        def membership():
            write('universe',constituents(ARCHIVE+'ind_nifty500list.csv',450))
        safe(membership)
        STATUS.update(phase='Checking market caps')
        safe(screen_caps)
        if STATUS['errors']>=2:
            # A network outage should not trigger hundreds of retries.
            update_symbol('RELIANCE',False)
            if read('caps',{}).get('RELIANCE',{}).get('at','')[:10]!=stamp()[:10]:
                raise ValueError('NSE and Yahoo unavailable. Retained the local snapshot.')
        STATUS.update(phase='Fetching sector indices',total=len(NAMES),done=0)
        def one(pair):
            safe(fetch_index,pair)
            with LOCK:
                STATUS['done']+=1
        with ThreadPoolExecutor(3) as pool:
            list(pool.map(one,zip(NAMES,SLUGS)))
        safe(update_sessions)
        members=stocks()
        symbols=[s for s,r in members.items() if r['status']=='Pending' or (mode=='all' and r['status']=='Eligible')]
        STATUS.update(phase='Updating stocks',total=len(symbols),done=0)
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda s:update_symbol(s,mode=='all'),symbols))
        if mode=='all':
            write('last_sync',dict(at=stamp(),errors=STATUS['errors']))
    except Exception as exc:
        STATUS.update(errors=STATUS['errors']+1,lastError=str(exc)[:150])
    finally:
        STATUS.update(running=False,phase='Partial refresh' if STATUS['errors'] else 'Refresh complete',finished=stamp())


def start(mode,sym=None):
    with LOCK:
        if STATUS['running']:
            raise ValueError('A refresh is already in progress')
        STATUS.update(running=True,phase='Reading NSE constituents',done=0,total=0,errors=0,lastError='')
        threading.Thread(target=sync,args=(mode,sym),daemon=True).start()
