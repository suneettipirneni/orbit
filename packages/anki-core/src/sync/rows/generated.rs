// Generated from the server schema. Do not edit by hand.
pub const TABLES: &[Table] = &[
    table("cards", "id,nid,did,ord,mod,usn,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,flags,data", 1, &[], None),
    table("notes", "id,guid,mid,mod,usn,tags,flds,sfld,csum,flags,data", 1, &[], None),
    table("revlog", "id,cid,usn,ease,ivl,lastIvl,factor,time,type", 1, &[], None),
    table("decks", "id,name,mtime_secs,usn,common,kind", 1, &[4, 5], None),
    table("config", "key,usn,mtime_secs,val", 1, &[3], None),
    table("library", "group_name,item_name,value", 2, &[], Some("library")),
    table("deck_config", "id,name,mtime_secs,usn,config", 1, &[4], None),
    table("notetypes", "id,name,mtime_secs,usn,config", 1, &[4], None),
    table("fields", "ntid,ord,name,config", 2, &[3], None),
    table("templates", "ntid,ord,name,mtime_secs,usn,config", 2, &[5], None),
    table("tags", "tag,usn,collapsed,config", 1, &[3], None),
    table("orbit_sets", "id,name,deleted_at", 1, &[], Some("studySets")),
    table("orbit_set_cards", "set_id,guid,ord,included", 3, &[], Some("studySets")),
    table("orbit_resolutions", "id,choice,version", 1, &[], None),
    table("graves", "oid,type,usn", 2, &[], None),
];
