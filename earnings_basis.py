"""Reconcile historical EPS pairs without changing raw Yahoo snapshots."""
from collections import defaultdict
import json
import market as m


def same(a, b):
    return a is not None and b is not None and abs(a-b) <= 0.02000001


def unique(values):
    out = []
    for v in values:
        if v is not None and not any(same(v, x) for x in out):
            out.append(v)
    return out


def observations(symbol, source):
    by_date = defaultdict(list)
    def collect(snapshot):
        for row in snapshot['rows']:
            if row['actual'] is not None:
                by_date[row['time'][:10]].append((snapshot['at'], row))
    collect(dict(at=m.SEED_TIME, rows=m.EVENTS.get(symbol, [])))
    for p in sorted((m.CACHE/'archive'/symbol).glob('*.json')):
        collect(json.loads(p.read_text()))
    collect(source)
    return by_date


def evidence_for(symbol):
    path=m.ROOT/'notes'/'eps_basis_evidence.json'
    return json.loads(path.read_text()).get(symbol, {}) if path.exists() else {}


def reconcile(row, observed, evidence, prior):
    """Return selected pair, compatible prior estimate and a blocking issue, if any."""
    selected=dict(row, providerEstimate=row['estimate'], providerActual=row['actual'],
                  epsBasis='Unverified Yahoo basis', estimateBasis='Unverified',
                  epsSourceAt=None, epsIssue=None)
    actuals=unique(r['actual'] for _,r in observed)
    estimates=unique(r['estimate'] for _,r in observed
                     if r['actual'] is not None)
    selected['epsObservedPairs']=sorted({(r['estimate'],r['actual']) for _,r in observed},
                                         key=lambda x:(x[1], x[0] is None, x[0] or 0))
    issue=None
    if evidence:
        selected.update(epsQuarter=evidence['quarter'], epsFiling=evidence['filing'],
                        epsReviewDate=evidence['reviewed'])
        known=evidence['consolidated']
        # Match the company filing to a complete Yahoo pair; never combine an
        # estimate from a standalone record with the consolidated actual.
        candidates=[(at,r) for at,r in observed if same(r['actual'],known) and r['estimate'] is not None]
        expected=evidence.get('estimate')
        if expected is not None:
            candidates=[(at,r) for at,r in candidates if same(r['estimate'],expected)]
        unexpected=any(not same(a,known) and not same(a,evidence.get('standalone')) for a in actuals)
        if row['actual'] is not None and same(row['actual'],known) and expected is not None and row['estimate'] is not None and not same(row['estimate'],expected):
            unexpected=True
        if unexpected:
            issue='New EPS values conflict with reviewed company filing; manual review required'
        elif not candidates or len(unique(r['estimate'] for _,r in candidates))>1:
            issue='No unique complete Yahoo estimate pair matches consolidated EPS'
        else:
            at,matched=max(candidates,key=lambda x:x[0])
            selected.update(estimate=matched['estimate'],actual=known,
                            epsBasis='Consolidated actual confirmed',
                            estimateBasis='Yahoo paired estimate; accounting basis not independently labelled',
                            epsSourceAt=at,epsEstimateSource=evidence.get('estimateSource','Archived Yahoo calendar pair'))
            # A saved prior estimate may belong to the standalone series. A
            # mismatch cannot be used for the reviewed consolidated replay.
            if prior and not same(prior[0], selected['estimate']):
                prior=None
    elif len(actuals)>1 or len(estimates)>1:
        issue='Conflicting historical Yahoo EPS pairs; accounting basis or revision unresolved'
    elif prior and row['actual'] is not None and not same(prior[0],row['estimate']):
        issue='Saved prior estimate differs from the reported Yahoo pair; accounting basis unconfirmed'
    if issue:
        selected.update(estimate=None,actual=None,epsBasis='Review required',epsIssue=issue)
        prior=None
    return selected,prior
