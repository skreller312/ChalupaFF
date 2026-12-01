(() => {
  const SUPABASE_URL = "https://insrrawshfbqyjkwgcos.supabase.co";
  const SUPABASE_KEY = "sb_publishable_pI_3fiKeMpk5vLf6wnNzJw_V8r21uTF";
  const STORAGE_KEY = "chalupaff_fantasy_draft_v1";
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const $ = id => document.getElementById(id);
  const state = { settings:null,seats:[],players:[],picks:[],mySeat:null,token:null,selectedSeat:null,channel:null,playerSort:"full_name",playerSortDir:1 };
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const notify = message => { $("toast").textContent=message; $("toast").classList.add("show"); clearTimeout(notify.timer); notify.timer=setTimeout(()=>$("toast").classList.remove("show"),3200); };
  const slots = ["QB1","QB2","RB1","RB2","RB3","WR1","WR2","WR3","TE1","TE2","FLEX"];
  const baseSlotCount = {QB:2,RB:3,WR:3,TE:2};
  const token = () => { const bytes=new Uint8Array(32); crypto.getRandomValues(bytes); return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join(""); };
  function restoreClaim() {
    try { const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||"null"); if(saved?.token&&saved?.seat){state.token=saved.token;state.mySeat=Number(saved.seat);$("managerName").value=saved.name||"";} } catch {}
  }
  function persistClaim(name) { localStorage.setItem(STORAGE_KEY,JSON.stringify({token:state.token,seat:state.mySeat,name})); }
  const seat = n => state.seats.find(x=>x.seat_number===n);
  const player = id => state.players.find(x=>x.player_id===id);
  const pickFor = (seatNo,slot) => state.picks.find(p=>p.seat_number===seatNo&&p.roster_slot===slot);
  const currentPick = () => {
    const n=state.picks.length+1, round=Math.floor((n-1)/4)+1, within=(n-1)%4+1;
    return {n,round,seat:round%2?within:5-within};
  };
  const isMyTurn = () => state.settings?.status==="drafting" && state.mySeat===currentPick().seat;
  const teamUsed = (seatNo,teamId) => state.picks.some(p=>p.seat_number===seatNo&&player(p.player_id)?.team_id===teamId);
  const drafted = id => state.picks.some(p=>p.player_id===id);
  function connection(ok) { $("connection").className="connection "+(ok?"online":"offline"); $("connection").innerHTML="<i></i> "+(ok?"LIVE UPDATES":"RECONNECTING"); }
  async function load() {
    const [settings,seats,players,picks]=await Promise.all([
      db.from("fantasy_draft_settings").select("*").eq("id",true).single(),
      db.from("fantasy_draft_seats").select("seat_number,display_name,claimed_at").order("seat_number"),
      db.from("fantasy_players").select("*").eq("is_playoff_eligible",true).order("full_name"),
      db.from("fantasy_draft_picks").select("*").order("pick_number")
    ]);
    if(settings.error) throw settings.error;
    for(const result of [seats,players,picks]) if(result.error) throw result.error;
    state.settings=settings.data; state.seats=seats.data||[]; state.players=players.data||[]; state.picks=picks.data||[];
    connection(true); render();
    $("updatedAt").textContent="Updated "+new Date().toLocaleTimeString([], {hour:"numeric",minute:"2-digit"});
  }
  function renderSeats() {
    $("seats").innerHTML=[1,2,3,4].map(n=>{const s=seat(n),mine=state.mySeat===n;return `<button class="seat ${s?"claimed":"open"} ${mine?"mine":""}" data-seat="${n}" ${s&&!mine?"disabled":""}><span class="seat-number">PICK ${n}</span><strong>${s?esc(s.display_name):"OPEN"}</strong><small>${mine?"YOUR POSITION":s?"CLAIMED":"TAP TO CLAIM"}</small></button>`;}).join("");
    $("seats").querySelectorAll("[data-seat]").forEach(el=>el.addEventListener("click",()=>{if(!seat(Number(el.dataset.seat))) openClaim(Number(el.dataset.seat));}));
    $("claimForm").classList.toggle("hidden",!state.selectedSeat);
    $("releaseSeat").classList.toggle("hidden",!state.mySeat||state.settings?.status!=="lobby");
    $("startDraft").classList.toggle("hidden",state.settings?.status!=="lobby"||state.seats.length!==4||state.mySeat!==1||state.players.length<44);
    $("mySeat").textContent=state.mySeat?"You control draft position "+state.mySeat:"Choose an open position to join.";
  }
  function openClaim(n) { state.selectedSeat=n; $("claimLabel").textContent="CLAIM DRAFT POSITION "+n; $("claimMessage").textContent=""; $("claimForm").classList.remove("hidden"); $("managerName").focus(); }
  async function claim(e) {
    e.preventDefault(); const name=$("managerName").value.trim(); if(!name)return;
    if(!state.token)state.token=token();
    const {error}=await db.rpc("claim_fantasy_draft_seat",{p_seat_number:state.selectedSeat,p_display_name:name,p_recovery_token:state.token});
    if(error){$("claimMessage").textContent=error.message;return;}
    state.mySeat=state.selectedSeat;state.selectedSeat=null;persistClaim(name);await load();notify("Draft position claimed.");
  }
  async function release() {
    if(!state.mySeat||!confirm("Release your draft position?"))return;
    const {data,error}=await db.rpc("release_fantasy_draft_seat",{p_seat_number:state.mySeat,p_recovery_token:state.token});
    if(error||!data){notify(error?.message||"Could not release position.");return;}
    localStorage.removeItem(STORAGE_KEY);state.mySeat=null;state.token=null;await load();notify("Draft position released.");
  }
  async function start() {
    if(!confirm("Start the draft? All four positions must be claimed and the player pool ready."))return;
    const {error}=await db.rpc("start_fantasy_draft",{p_recovery_token:state.token});
    if(error){notify(error.message);return;} await load();notify("The draft is live!");
  }
  function renderBoard() {
    const picksByRound=Array.from({length:11},(_,i)=>state.picks.filter(p=>p.round_number===i+1));
    $("draftBoard").innerHTML=`<div class="board-grid"><div class="board-label">RD</div>${[1,2,3,4].map(n=>`<div class="board-manager">${esc(seat(n)?.display_name||"Position "+n)}</div>`).join("")}
      ${picksByRound.map((items,i)=>{const round=i+1,order=round%2?[1,2,3,4]:[4,3,2,1];const cells=[1,2,3,4].map(sn=>{const p=items.find(x=>x.seat_number===sn),pl=p&&player(p.player_id);const pickNo=(round-1)*4+(round%2?sn:5-sn);return `<div class="pick-cell ${p?"filled":""} ${state.settings?.status==="drafting"&&currentPick().round===round&&currentPick().seat===sn?"on-clock":""}"><small>${pickNo}</small>${p&&pl?`<b>${esc(pl.full_name)}</b><span>${esc(pl.team_abbr)} · ${pl.position}</span>`:"—"}</div>`;}).join("");return `<div class="round-label">${round}</div>${cells}`;}).join("")}</div>`;
    if(state.settings?.status==="drafting"){const cp=currentPick();$("onClock").textContent="ON THE CLOCK: "+(seat(cp.seat)?.display_name||"POSITION "+cp.seat)+" · PICK "+cp.n;}else $("onClock").textContent=state.settings?.status==="complete"?"DRAFT COMPLETE":"WAITING TO START";
  }
  function renderPlayers() {
    const search=$("playerSearch").value.trim().toLowerCase(),pos=$("positionFilter").value,team=$("teamFilter").value;
    const available=state.players.filter(p=>!drafted(p.player_id));
    const filtered=available.filter(p=>(!search||p.full_name.toLowerCase().includes(search)||p.team_abbr.toLowerCase().includes(search))&&(!pos||p.position===pos)&&(!team||p.team_id===team));
    const sortKey=state.playerSort;
    filtered.sort((a,b)=>{
      const av=a[sortKey],bv=b[sortKey];
      const cmp=sortKey==="full_name"||sortKey==="team_abbr"||sortKey==="position"
        ? String(av??"").localeCompare(String(bv??""))
        : (Number(av)||0)-(Number(bv)||0);
      return cmp*state.playerSortDir;
    });
    document.querySelectorAll("[data-player-sort]").forEach(el=>{
      const active=el.dataset.playerSort===sortKey;
      el.classList.toggle("sorted",active);
      el.setAttribute("aria-sort",active?(state.playerSortDir===1?"ascending":"descending"):"none");
      const arrow=el.querySelector(".sort-arrow");
      if(arrow)arrow.textContent=active?(state.playerSortDir===1?"↑":"↓"):"↕";
    });
    $("availableCount").textContent=available.length+" AVAILABLE";
    const teams=[...new Map(state.players.map(p=>[p.team_id,{id:p.team_id,name:p.team_name,abbr:p.team_abbr}])).values()].sort((a,b)=>a.name.localeCompare(b.name));
    const current= $("teamFilter").value;
    $("teamFilter").innerHTML='<option value="">All teams</option>'+teams.map(t=>`<option value="${esc(t.id)}">${esc(t.abbr)}</option>`).join("");$("teamFilter").value=current;
    $("players").innerHTML=filtered.length===0&&state.players.length===0?'<div class="empty player-placeholder"><strong>PLAYER DATA PLACEHOLDER</strong><span>The playoff player pool has not been loaded yet. Draft positions can be claimed now; drafting opens once eligible players are added.</span></div>':filtered.slice(0,250).map(p=>{const blocked=state.mySeat&&(teamUsed(state.mySeat,p.team_id)||!canUsePosition(p));const disabled=!isMyTurn()||blocked;return `<article class="player-row"><div class="player-identity">${p.headshot_url?`<img src="${esc(p.headshot_url)}" alt="" loading="lazy">`:'<span class="avatar">'+esc(p.position)+'</span>'}<div><b>${esc(p.full_name)}</b><small>${esc(p.team_abbr)} · ${p.position}</small></div></div><strong>${fmt(p.avg_ppg)}</strong><span>${fmt(p.season_points)}</span><span>${fmt(p.last4_points)}</span><button class="draft-button" data-draft="${esc(p.player_id)}" ${disabled?"disabled":""}>DRAFT</button></article>`;}).join("")||(state.players.length?'<p class="empty">No available players match those filters.</p>':'');
    $("players").querySelectorAll("[data-draft]").forEach(b=>b.addEventListener("click",()=>makePick(b.dataset.draft)));
  }
  function fmt(v) { return v==null?"—":Number(v).toFixed(1); }
  function canUsePosition(p) {
    if(!state.mySeat)return false;
    const count=state.picks.filter(x=>x.seat_number===state.mySeat&&player(x.player_id)?.position===p.position).length;
    const baseLimits={QB:2,RB:3,WR:3,TE:2};
    const flexUsed=state.picks.some(x=>x.seat_number===state.mySeat&&x.roster_slot==="FLEX");
    if(count < (baseLimits[p.position]||0)) return true;
    return p.position!=="QB" && count===(baseLimits[p.position]||0) && !flexUsed;
  }
  async function makePick(id) {
    if(!isMyTurn()||!state.token)return;
    const p=player(id);if(!p)return;
    if(teamUsed(state.mySeat,p.team_id)){notify("You already have a player from "+p.team_name+".");return;}
    const b=$("players").querySelector('[data-draft="'+CSS.escape(id)+'"]');if(b)b.disabled=true;
    const {error}=await db.rpc("make_fantasy_draft_pick",{p_recovery_token:state.token,p_player_id:id});
    if(error){notify(error.message);await load();return;}await load();notify(p.full_name+" drafted.");
  }
  function renderRoster() {
    const mine=state.picks.filter(p=>p.seat_number===state.mySeat),used=new Set(mine.map(p=>p.roster_slot));
    $("rosterProgress").textContent=mine.length+" / 11";
    $("myRoster").innerHTML=slots.map(slot=>{const p=mine.find(x=>x.roster_slot===slot),pl=p&&player(p.player_id);return `<div class="roster-slot ${pl?"filled":""}"><span>${slot}</span><div>${pl?`<b>${esc(pl.full_name)}</b><small>${esc(pl.team_abbr)} · ${pl.position}</small>`:'<small>Open roster spot</small>'}</div></div>`;}).join("");
  }
  function renderScoring() {
    const rules=[["Passing yards","25 yards = 1 pt"],["Passing TD","+4"],["Interception","−1"],["Rushing yards","10 yards = 1 pt"],["Rushing TD","+6"],["Receiving yards","10 yards = 1 pt"],["Reception","+0.5"],["Receiving TD","+6"],["2-point conversion","+2"],["Fumble lost","−2"]];
    $("scoringRules").innerHTML=rules.map(x=>`<div><span>${x[0]}</span><b>${x[1]}</b></div>`).join("");
  }
  function render() {
    $("draftStatus").textContent=(state.settings?.status||"lobby").toUpperCase();
    $("pickStatus").textContent=state.picks.length+" / 44 PICKS MADE";
    renderSeats();renderBoard();renderPlayers();renderRoster();renderScoring();
  }
  function subscribe() {
    if(state.channel)db.removeChannel(state.channel);
    state.channel=db.channel("fantasy-playoffs-draft").on("postgres_changes",{event:"*",schema:"public",table:"fantasy_draft_seats"},load)
      .on("postgres_changes",{event:"*",schema:"public",table:"fantasy_draft_picks"},load)
      .on("postgres_changes",{event:"*",schema:"public",table:"fantasy_draft_settings"},load)
      .on("postgres_changes",{event:"*",schema:"public",table:"fantasy_players"},load)
      .subscribe(status=>{if(status==="SUBSCRIBED")connection(true);else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")connection(false);});
  }
  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));$("draftTab").classList.toggle("hidden",b.dataset.tab!=="draft");$("scoringTab").classList.toggle("hidden",b.dataset.tab!=="scoring");}));
  $("claimForm").addEventListener("submit",claim);$("releaseSeat").addEventListener("click",release);$("startDraft").addEventListener("click",start);
  ["playerSearch","positionFilter","teamFilter"].forEach(id=>$(id).addEventListener(id==="playerSearch"?"input":"change",renderPlayers));
  document.querySelectorAll("[data-player-sort]").forEach(el=>el.addEventListener("click",()=>{
    const key=el.dataset.playerSort;
    if(state.playerSort===key)state.playerSortDir*=-1;
    else{state.playerSort=key;state.playerSortDir=1;}
    renderPlayers();
  }));
  restoreClaim();renderScoring();
  load().then(()=>{ $("setupNotice").classList.add("hidden"); subscribe(); }).catch(e=>{connection(false);$("setupNotice").classList.remove("hidden");$("setupNotice").textContent="DATABASE SETUP REQUIRED — run fantasy-playoffs/supabase-setup.sql in the ChalupaFF Supabase project to activate seat claims and live draft-room sync. "+e.message;notify("Draft room database setup is not complete.");});
  setInterval(()=>load().catch(()=>connection(false)),30000);
})();