"""Read-only portfolio inputs from the existing strategy and local price snapshot."""
from datetime import date, timedelta
import market as m
from strategy import history


def portfolio(start, end):
    try:
        first, last = date.fromisoformat(start), date.fromisoformat(end)
    except (TypeError, ValueError):
        raise ValueError('Select valid start and end dates')
    if first > last or last > m.now().date() or (last-first).days > 3652:
        raise ValueError('Choose a date range of up to ten years ending no later than today')
    scan = (first-timedelta(days=7)).isoformat()
    cutoff = max((d for d in m.SESSIONS if d <= end), default=None)
    config = m.settings()
    members = [s for s in m.stocks().values() if s['status']=='Eligible']
    reports = []
    calendar_count = 0
    for stock in members:
        sym = stock['symbol']
        source = m.events_for(sym)
        calendar_count += bool(source['rows'])
        if not any(scan <= e['time'][:10] <= end for e in source['rows']):
            continue
        h = history(sym, config)
        events = [e for e in h['events'] if scan <= e['date'] <= end]
        close = next((v for d,v in h['prices'] if d==cutoff),None)
        reports.append(dict(stock=h['stock'],events=events,close=close,through=h['through']))
    return dict(start=start,end=end,cutoff=cutoff,settings=config,
                eligible=len(members),calendarCount=calendar_count,reports=reports,
                fetchedAt=m.stamp())
