"""One independent, long-only replay per distinct Yahoo result date."""
from bisect import bisect_right
from collections import defaultdict
from datetime import date
import market as m
from earnings_basis import observations, evidence_for, reconcile


def pct(value,base):
    return round((value/base-1)*100,8)


def exit_bar(bar, stop, target):
    o,h,l,_ = bar
    if o<=stop:
        return 'Stop hit',o
    if o>=target:
        return 'Target hit',target
    if l<=stop and h>=target:
        return 'Ambiguous',None
    if l<=stop:
        return 'Stop hit',stop
    if h>=target:
        return 'Target hit',target
    return None


def minutes(bars,d,day):
    # Use only bars on the same price basis as the daily series.
    times=[f'{n//60:02}:{n%60:02}' for n in range(555,930,5)]
    group={t:bars[d+' '+t] for t in times if d+' '+t in bars}
    if not group or any(b[1]>day[1]*1.003 or b[2]<day[2]*.997 for b in group.values()):
        return {}
    if '09:15' in group and abs(group['09:15'][0]/day[0]-1)>.015:
        return {}
    return group


def replay(e,stock,days,prices,intra,config,prior,conflict):
    d=e['time'][:10]
    chosen=prior.get(d)
    estimate=chosen[0] if chosen else e['estimate']
    actual=e['actual']
    out=dict(e,date=d,estimate=estimate,providerEstimate=e.get('providerEstimate',e['estimate']),
             providerActual=e.get('providerActual',e['actual']),captured=chosen[1] if chosen else None,
             decision='Unavailable',outcome='—',method='—',matched=False,verified=False)
    issues=[]
    if e.get('epsIssue'):
        issues.append(e['epsIssue'])
    if estimate is None:
        issues.append('No EPS estimate')
    elif estimate<=0:
        issues.append('Non-positive estimate')
    if actual is None:
        issues.append('No reported EPS')
    if estimate is not None and estimate>0 and actual is not None:
        out['surprise']=pct(actual,estimate)
        if out['surprise']<config['beat']:
            issues.append('EPS below threshold')
    if conflict:
        issues.append('Conflicting Yahoo events on one date')
    idx=bisect_right(days,d)
    d0=prices.get(d)
    if not d0:
        issues.append('No announcement-day low')
    else:
        out['d0low']=d0[2]
    if idx and days[idx-1] in prices and (date.fromisoformat(d)-date.fromisoformat(days[idx-1])).days<=6:
        out['previous']=prices[days[idx-1]][3]
    else:
        issues.append('No previous close')
    if idx>=len(days):
        issues.append('Awaiting next session')
    else:
        d1=days[idx]
        out['session']=d1
        if d1 not in prices or (date.fromisoformat(d1)-date.fromisoformat(d)).days>7:
            issues.append('Next session price missing')
        elif out.get('previous'):
            day=prices[d1]
            prev=out['previous']
            out.update(open=day[0],gap=pct(day[0],prev),close=day[3],closePct=pct(day[3],prev))
            if out['gap']<config['gap']:
                issues.append('Opening gap too small')
            micro=minutes(intra,d1,day)
            if '11:25' in micro:
                checkpoint=micro['11:25'][3]
                out.update(check=checkpoint,checkPct=pct(checkpoint,prev))
                if out['checkPct']<config['gap']:
                    issues.append('11:30 below threshold')
            if '11:25' in micro and '12:00' in micro:
                entry=micro['12:00'][0]
                out.update(method='12:00',confirmation=out['checkPct'])
            else:
                entry=day[3]
                out.update(method='Close',confirmation=out['closePct'])
                if out['closePct']<config['gap']:
                    issues.append('Close below threshold')
            if d0 and entry<=d0[2]:
                issues.append('Entry at or below stop')
    if issues:
        out['reason']=' · '.join(issues)
        if not e.get('epsIssue') and any(x in issues for x in ['Non-positive estimate','EPS below threshold','Opening gap too small',
                                    '11:30 below threshold','Close below threshold','Entry at or below stop']):
            out['decision']='No trade'
        return out

    stop=d0[2]
    target=round(entry*(1+config['fixed']/100) if config['mode']=='fixed'
                 else entry+config['multiple']*(entry-stop),2)
    if target<=entry:
        out['reason']='Target rounds to entry'
        return out
    verified=bool(chosen and stock['status']=='Eligible')
    out.update(matched=True,verified=verified,decision='Signal' if verified else 'Replay',
               reason='Price and EPS checks passed',entry=entry,stop=stop,target=target,outcome='Open')
    if not chosen:
        out['reason']+=' · Estimate timing unverified'
    if stock['status']!='Eligible':
        out['reason']+=' · Market cap pending'

    def finish(result,when):
        label,price=result
        out.update(outcome=label,exitTime=when,exit=price)
        if price is not None:
            out['returnPct']=pct(price,entry)
        return out

    if out['method']=='12:00':
        for n in range(720,930,5):
            t=f'{n//60:02}:{n%60:02}'
            if t not in micro:
                if day[1]>=target or day[2]<=stop:
                    return finish(('Incomplete',None),d1+' '+t)
                break
            hit=exit_bar(micro[t],stop,target)
            if hit:
                return finish(hit,d1+' '+t)
    # No use of any D1 extremes before a close fill.
    for t in days[idx+1:]:
        if t not in prices:
            return finish(('Incomplete',None),t)
        hit=exit_bar(prices[t],stop,target)
        if hit:
            if hit[0]=='Ambiguous':
                series=minutes(intra,t,prices[t])
                if len(series)==75:
                    for moment,b in series.items():
                        first=exit_bar(b,stop,target)
                        if first:
                            return finish(first,t+' '+moment)
            return finish(hit,t)
    return out


def history(symbol,config):
    stock=m.stocks().get(symbol)
    if not stock or stock['status']=='Excluded':
        raise ValueError('Outside the eligible universe')
    source=m.events_for(symbol)
    saved=m.bars_for(symbol)
    intra=m.read('intraday/'+symbol,dict(bars={},at=None))
    prior=m.prior_estimates(symbol)
    eps_observations=observations(symbol,source)
    evidence=evidence_for(symbol)
    groups=defaultdict(list)
    now=m.stamp()
    for e in source['rows']:
        if e['time'][:10]<now[:10] or (e['time'][:10]==now[:10] and e['actual'] is not None):
            groups[e['time'][:10]].append(e)
    prices=saved['bars']
    days=m.SESSIONS
    events=[]
    for d,items in sorted(groups.items(),reverse=True):
        ranked=sorted(items,key=lambda e:(e['actual'] is not None,e['estimate'] is not None),reverse=True)
        conflict=len({(e['estimate'],e['actual']) for e in items if e['actual'] is not None})>1
        selected, compatible_prior=reconcile(ranked[0],eps_observations.get(d,[]),evidence.get(d),prior.get(d))
        # A reviewed consolidated pair can disambiguate same-date mixed-basis rows.
        conflict=conflict and selected.get('epsBasis')!='Consolidated actual confirmed'
        events.append(replay(selected,stock,days,prices,intra['bars'],config,
                             {d:compatible_prior} if compatible_prior else {},conflict))
    return dict(stock=stock,events=events,prices=[[d,p[3]] for d,p in sorted(prices.items())],
                earningsAt=source['at'],dailyAt=saved['at'],minutesAt=intra['at'],
                through=max(prices,default=None),settings=config)
