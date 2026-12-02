"""Write expected reports from Anki for the scheduling and study-day boundaries."""
import json
import sys
from pathlib import Path
from anki.collection import Collection

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from study_statistics_oracle import DAY_MS, study_statistics, statistics_cards

col = Collection(sys.argv[1])
try:
    parent, child, other = [col.decks.add_normal_deck_with_name(n).id
                             for n in ("Study", "Study::星", "Study group")]
    filtered = col.decks.new_filtered("Preview")
    today, cutoff = col.sched.today, col.sched.day_cutoff
    end = cutoff * 1000
    for i, (deck, queue, kind, due, origin, creation) in enumerate([
        (child, 2, 2, today+6, 0, end-7*DAY_MS+999),
        (parent, -2, 2, today, 0, end-7*DAY_MS+1000),
        (child, -3, 2, today+1, 0, end),
        (filtered, 1, 1, 0, child, end+999),
        (other, -1, 2, today+2, 0, end+1000),
        (other, 0, 0, 1, 0, end-8*DAY_MS),
        (child, 1, 1, cutoff-120, 0, end-29*DAY_MS),
    ]):
        note = col.new_note(col.models.by_name("Basic"))
        note.fields = [str(i), "Answer"]
        col.add_note(note, child if origin else deck)
        cid = note.cards()[0].id
        col.db.execute("update cards set id=?, did=?, odid=?, odue=?, queue=?, type=?, due=? where id=?",
                       creation,deck,origin,cutoff+2*86400,queue,kind,due,cid)
        for j, (days, rating, typ, interval, factor) in enumerate([
            (1, 1, 1, 21, 2500), (1, 4, 3, 21, 0), (2, 2, 0, -86400, 2500),
            (3, 3, 2, -60, 2000), (7, 4, 3, 20, 1800), (7, 0, 4, 21, 0),
            (30, 2, 1, 0, 2500), (365, 1, 1, 25, 2500), (0, 4, 1, 3, 2500),
        ]):
            col.db.execute("insert into revlog values(?,?,-1,?,30,?,?,1234,?)",
                           end-days*DAY_MS + i*10+j,creation,rating,interval,factor,typ)
    col.db.execute("insert into revlog values(?,1,-1,3,20,21,2500,2500,1)", end-1)
    reports = []
    searches = []
    for deck in [None,parent,child,other,filtered]:
        for days in [7,30,365]:
            reports.append([deck,days,study_statistics(col,days,deck)])
        for start, stop, rating in [(end-7*DAY_MS,end,None), (end-DAY_MS,end,1),
                                     (end-DAY_MS+1,end-1,4),(end-3*DAY_MS,end-2*DAY_MS,2)]:
            query = statistics_cards(col,start,stop,deck,rating)
            args = dict(startMs=start,endMs=stop)
            if deck is not None:
                args["deckId"] = deck
            if rating is not None:
                args["rating"] = rating
            searches.append([args,sorted(col.find_cards(query)),query])
    Path(sys.argv[2]).write_text(json.dumps(dict(timing=dict(today=today,cutoff=cutoff),
                                                reports=reports,searches=searches)))
finally:
    col.close()
