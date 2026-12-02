from anki.collection import OpChangesWithCount
from anki.consts import QUEUE_TYPE_MANUALLY_BURIED, QUEUE_TYPE_SIBLING_BURIED, QUEUE_TYPE_SUSPENDED

from card_selection import selected_cards


def change_cards(col, args):
    cards = selected_cards(col, args["cardIds"])
    action = args["action"]
    if action == "flag":
        flag = args.get("flag")
        if type(flag) is not int or not 0 <= flag <= 7:
            raise ValueError("Choose a flag.")
        return col.set_user_flag_for_cards(flag, list(cards))

    if action == "suspend":
        return col.sched.suspend_cards([cid for cid, queue in cards.items() if queue != QUEUE_TYPE_SUSPENDED])
    if action == "bury":
        return col.sched.bury_cards([cid for cid, queue in cards.items() if queue >= 0])

    # Both native restore methods clear buried AND suspended states. Restrict the
    # IDs to the requested queue so a mixed selection keeps its other states.
    if action == "unsuspend":
        ids = [cid for cid, queue in cards.items() if queue == QUEUE_TYPE_SUSPENDED]
        changes = col.sched.unsuspend_cards(ids)
    elif action == "unbury":
        ids = [cid for cid, queue in cards.items() if queue in (QUEUE_TYPE_SIBLING_BURIED, QUEUE_TYPE_MANUALLY_BURIED)]
        changes = col.sched.unbury_cards(ids)
    else:
        raise ValueError("Unknown card action.")
    return OpChangesWithCount(changes=changes, count=len(ids))
