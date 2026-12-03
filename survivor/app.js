(() => {
  const URL = "https://insrrawshfbqyjkwgcos.supabase.co";
  const KEY = "sb_publishable_pI_3fiKeMpk5vLf6wnNzJw_V8r21uTF";
  const LOCK_DEFAULT = "2027-01-16T18:00:00Z";
  const ROUNDS = {1:"WILD CARD",2:"DIVISIONAL",3:"CONFERENCE CHAMPIONSHIPS",4:"SUPER BOWL"};
  const POINTS = {1:1,2:2,3:4,4:8};
  const SLOTS = [
    ["AFC_WC_2_7",1,"AFC","AFC 2 vs 7"],["AFC_WC_3_6",1,"AFC","AFC 3 vs 6"],["AFC_WC_4_5",1,"AFC","AFC 4 vs 5"],
    ["NFC_WC_2_7",1,"NFC","NFC 2 vs 7"],["NFC_WC_3_6",1,"NFC","NFC 3 vs 6"],["NFC_WC_4_5",1,"NFC","NFC 4 vs 5"],
    ["AFC_DIV_TOP",2,"AFC","AFC top seed matchup"],["AFC_DIV_OTHER",2,"AFC","AFC remaining matchup"],
    ["NFC_DIV_TOP",2,"NFC","NFC top seed matchup"],["NFC_DIV_OTHER",2,"NFC","NFC remaining matchup"],
    ["AFC_CHAMP",3,"AFC","AFC Championship"],["NFC_CHAMP",3,"NFC","NFC Championship"],["SUPER_BOWL",4,"SB","Super Bowl LXI"]
  ];
  const $ = id => document.getElementById(id);
  const db = window.supabase && window.supabase.createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  const s = {user:null,profile:null,profiles:[],teams:[],games:[],picks:[],pickStatus:[],entries:[],settings:null,page:"overview",viewUser:null,channel:null,busy:false};
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const team = id => s.teams.find(t=>t.team_id===id);
  const game = slot => s.games.find(g=>g.game_slot===slot);
  const profile = id => s.profiles.find(p=>p.user_id===id);
  const entry = id => s.entries.find(p=>p.user_id===id);
  const pick = (uid,slot) => s.picks.find(p=>p.user_id===uid&&p.game_slot===slot)?.team_id || "";
  const lockAt = () => s.settings?.lock_at || LOCK_DEFAULT;
  const locked = () => Date.now() >= new Date(lockAt()).getTime();
  const notify = msg => {const el=$("toast");el.textContent=msg;el.classList.add("show");clearTimeout(notify.t);notify.t=setTimeout(()=>el.classList.remove("show"),3000);};
  const teamName = id => team(id)?.name || "TBD";
  const logo = (id,small) => {const t=team(id);return t&&t.logo_url?'<img class="team-logo '+(small?'small':'')+'" src="'+esc(t.logo_url)+'" alt="" loading="lazy">':'';};
  const ctDate = d => d?new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(d))+" CT":"TIME TBD";
  const connection = mode => {const el=$("connectionStatus");el.className="connection "+mode;el.innerHTML="<i></i> "+(mode==="online"?"LIVE DATA":mode==="offline"?"OFFLINE":"CONNECTING");};

  async function load(){
    if(!s.user||s.busy)return;s.busy=true;
    try{
      const res=await Promise.all([
        db.from("profiles").select("user_id,display_name,is_admin,created_at"),
        db.from("teams").select("*").order("conference").order("seed"),
        db.from("games").select("*").order("round").order("game_slot"),
        db.from("picks").select("*"),
        db.from("bracket_entries").select("*"),
        db.from("league_settings").select("*").eq("id",true).maybeSingle()
      ]);
      for(const r of res)if(r.error)throw r.error;
      s.profiles=res[0].data||[];s.teams=res[1].data||[];s.games=res[2].data||[];s.picks=res[3].data||[];s.entries=res[4].data||[];s.settings=res[5].data||null;
      const statusResult=await db.rpc("get_survivor_pick_status");
      if(statusResult.error){
        console.warn("Pick progress RPC unavailable; using visible picks as a temporary fallback.",statusResult.error);
        s.pickStatus=s.profiles.map(p=>({user_id:p.user_id,picks_submitted:s.picks.filter(x=>x.user_id===p.user_id).length}));
      }else s.pickStatus=statusResult.data||[];
      s.profile=profile(s.user.id);
      $("adminNav").classList.toggle("hidden",!s.profile?.is_admin);
      $("welcomeText").textContent="Welcome back, "+(s.profile?.display_name||s.user.email.split("@")[0])+". Make every pick count.";
      $("lastUpdated").textContent="Updated "+new Date().toLocaleTimeString([],{hour:"numeric",minute:"2-digit"});
      connection("online");render();
    }catch(e){console.error(e);connection("offline");notify("Could not refresh league data: "+e.message);}
    finally{s.busy=false;}
  }

  function subscribe(){
    if(s.channel)db.removeChannel(s.channel);
    s.channel=db.channel("survivor-live")
      .on("postgres_changes",{event:"*",schema:"public",table:"games"},load)
      .on("postgres_changes",{event:"*",schema:"public",table:"picks"},load)
      .on("postgres_changes",{event:"*",schema:"public",table:"profiles"},load)
      .subscribe(st=>{if(st==="SUBSCRIBED")connection("online");});
  }

  function playerScore(uid){
    let points=0,correct=0,finals=0;
    s.picks.filter(p=>p.user_id===uid).forEach(p=>{const g=game(p.game_slot);if(g?.status==="final"&&g.winner_team_id){finals++;if(g.winner_team_id===p.team_id){points+=POINTS[g.round]||0;correct++;}}});
    return {points,correct,finals,pickCount:s.picks.filter(p=>p.user_id===uid).length};
  }
  function standings(){
    const sb=game("SUPER_BOWL");
    return s.profiles.map(p=>{
      const sc=playerScore(p.user_id),be=entry(p.user_id);
      const dist=sb?.status==="final"&&sb.home_score!=null&&sb.away_score!=null&&be?.super_bowl_total!=null?Math.abs(sb.home_score+sb.away_score-be.super_bowl_total):null;
      return Object.assign({},p,sc,{entry:be,distance:dist});
    }).sort((a,b)=>b.points-a.points||(a.distance??999)-(b.distance??999)||a.display_name.localeCompare(b.display_name));
  }
  function wcWinners(conf,uid){return [conf+"_WC_2_7",conf+"_WC_3_6",conf+"_WC_4_5"].map(sl=>pick(uid,sl)).filter(Boolean);}
  function candidates(slot,uid){
    if(slot.indexOf("_WC_")>=0){const p=slot.split("_"),c=p[0],a=+p[2],b=+p[3];return s.teams.filter(t=>t.conference===c&&(t.seed===a||t.seed===b)).sort((x,y)=>x.seed-y.seed);}
    if(slot.endsWith("_DIV_TOP")||slot.endsWith("_DIV_OTHER")){
      const c=slot.split("_")[0],w=wcWinners(c,uid),one=s.teams.find(t=>t.conference===c&&t.seed===1),sorted=w.map(team).filter(Boolean).sort((a,b)=>b.seed-a.seed);
      if(w.length!==3||!one||sorted.length!==3)return [];
      return (slot.endsWith("_DIV_TOP")?[one.team_id,sorted[0].team_id]:sorted.slice(1).map(t=>t.team_id)).map(team).filter(Boolean);
    }
    if(slot.endsWith("_CHAMP")){const c=slot.split("_")[0];return [pick(uid,c+"_DIV_TOP"),pick(uid,c+"_DIV_OTHER")].filter(Boolean).map(team).filter(Boolean);}
    if(slot==="SUPER_BOWL")return [pick(uid,"AFC_CHAMP"),pick(uid,"NFC_CHAMP")].filter(Boolean).map(team).filter(Boolean);
    return [];
  }
  function matchup(g,slot){if(g?.home_team_id&&g?.away_team_id)return [team(g.home_team_id),team(g.away_team_id)].filter(Boolean);return candidates(slot,s.user.id);}
  function distribution(slot){
    const rows=s.picks.filter(p=>p.game_slot===slot),total=s.profiles.length,counts={};rows.forEach(p=>counts[p.team_id]=(counts[p.team_id]||0)+1);
    return {counts,total};
  }
  function gameCard(slot){
    const g=game(slot),meta=SLOTS.find(x=>x[0]===slot),round=meta[1],teams=g?.home_team_id&&g?.away_team_id?[team(g.home_team_id),team(g.away_team_id)].filter(Boolean):[];
    const home=g?.home_team_id?team(g.home_team_id):teams[0],away=g?.away_team_id?team(g.away_team_id):teams[1];
    const stateLabel=g?.status==="in_progress"?"LIVE":g?.status==="final"?"FINAL":"SCHEDULED";
    const score=g?.home_score!=null&&g?.away_score!=null?g.home_score+" — "+g.away_score:"VS";
    let bars="";
    if(locked()&&teams.length){const d=distribution(slot);bars=teams.map(t=>{const pct=d.total?Math.round((d.counts[t.team_id]||0)/d.total*100):0;return '<div class="pick-bar">'+logo(t.team_id,true)+'<div class="pick-bar-track"><div class="pick-bar-fill" style="width:'+pct+'%"></div></div><span>'+pct+'%</span></div>';}).join("");}
    return '<article class="game-card"><div class="game-card-top"><span>'+esc(ROUNDS[round])+' • '+esc(slot.replaceAll("_"," "))+'</span><span class="game-state">'+stateLabel+'</span></div><div class="game-match"><div class="game-team">'+(home?logo(home.team_id,true):'')+'<span class="team-name">'+esc(home?.abbreviation||"TBD")+'<small class="subtle">'+esc(home?.name||"Matchup pending")+'</small></span></div><strong class="game-score">'+score+'</strong><div class="game-team away"><span class="team-name">'+esc(away?.abbreviation||"TBD")+'<small class="subtle">'+esc(away?.name||"Matchup pending")+'</small></span>'+(away?logo(away.team_id,true):'')+'</div></div><div class="game-foot"><span>'+(g?.kickoff_at?ctDate(g.kickoff_at):"Kickoff TBD")+'</span><span>'+(g?.winner_team_id?"Winner: "+esc(teamName(g.winner_team_id)):locked()?"Picks revealed":"Picks hidden")+'</span></div>'+bars+'</article>';
  }
  function championCell(uid){
    if(!locked())return '<span class="champion-hidden">?</span>';
    const id=pick(uid,"SUPER_BOWL"),t=team(id);
    return t?'<span class="champion-cell">'+logo(id,true)+'<b>'+esc(t.abbreviation)+'</b></span>':'<span class="champion-missing">—</span>';
  }
  function poolTable(limit,full){
    const counts=new Map(s.pickStatus.map(x=>[x.user_id,Number(x.picks_submitted)||0]));
    const rows=s.profiles.map(p=>Object.assign({},p,{submitted:counts.get(p.user_id)||0}))
      .sort((a,b)=>(b.submitted===13?1:0)-(a.submitted===13?1:0)||b.submitted-a.submitted||a.display_name.localeCompare(b.display_name));
    return '<div class="pool-summary"><b>'+s.profiles.length+'</b><span>PLAYERS JOINED</span><b>'+rows.filter(p=>p.submitted===13).length+'</b><span>BRACKETS COMPLETE</span></div>'+
      '<table class="leader-table pool-table"><thead><tr><th>PLAYER</th><th>CHAMPION</th><th>PICKS</th><th>STATUS</th></tr></thead><tbody>'+
      rows.slice(0,limit).map(p=>'<tr><td><span class="player-name">'+esc(p.display_name)+' '+(p.user_id===s.user.id?'<span class="badge">YOU</span>':'')+'</span></td><td>'+championCell(p.user_id)+'</td><td class="pool-count">'+p.submitted+'/13</td><td><span class="pick-status '+(p.submitted===13?'complete':p.submitted>0?'progress':'not-started')+'">'+(p.submitted===13?'COMPLETE':p.submitted>0?'IN PROGRESS':'NOT STARTED')+'</span></td></tr>').join('')+
      '</tbody></table>'+(rows.length>limit?'<p class="subtle">Showing '+limit+' of '+rows.length+' players.</p>':'')+
      '<p class="subtle pool-privacy">Team selections and tiebreaker predictions remain private until the bracket locks.</p>';
  }
  function leaderboardTable(limit,full){
    if(!locked())return poolTable(limit,full);
    const rows=standings().slice(0,limit);
    return '<table class="leader-table"><thead><tr><th>RANK</th><th>PLAYER</th><th>CHAMPION</th><th>RECORD</th><th style="text-align:right">PTS</th></tr></thead><tbody>'+rows.map((p,i)=>'<tr class="clickable" data-player="'+p.user_id+'"><td><span class="rank '+(i===0?"first":"")+'">'+(full?String(i+1).padStart(2,"0"):i+1)+'</span></td><td><span class="player-name">'+esc(p.display_name)+' '+(p.user_id===s.user.id?'<span class="badge">YOU</span>':'')+'</span></td><td>'+championCell(p.user_id)+'</td><td class="subtle">'+p.correct+'/'+p.finals+'</td><td class="points">'+p.points+'</td></tr>').join("")+'</tbody></table>';
  }
  function overview(){
    const me=playerScore(s.user.id),live=s.games.filter(g=>g.status==="in_progress"),up=s.games.filter(g=>g.status==="scheduled"&&g.kickoff_at).sort((a,b)=>new Date(a.kickoff_at)-new Date(b.kickoff_at));
    const games=(live.length?live:up).slice(0,3);
    return '<div class="grid-two"><section><div class="section-head"><div><h2>YOUR CAMPAIGN</h2><p>How your bracket is tracking.</p></div><span class="badge">'+(locked()?"BRACKET LOCKED":"PICKS OPEN")+'</span></div><div class="panel"><div class="stat-pills"><span>POINTS <b>'+me.points+'</b></span><span>CORRECT <b>'+me.correct+'/'+me.finals+'</b></span><span>SUBMITTED <b>'+me.pickCount+'/13</b></span></div><div class="save-row"><p>'+(locked()?"Your bracket is locked. Follow the live race.":"Your picks stay private until lock. Complete all 13 selections.")+'</p><button class="btn btn-save" data-goto="bracket">'+(locked()?"VIEW BRACKET":"MAKE PICKS")+' →</button></div></div><div class="section-head"><div><h2>LEAGUE LEADERS</h2><p>Open a player bracket after lock.</p></div><button class="ghost" data-goto="leaderboard">FULL STANDINGS →</button></div><div class="panel">'+leaderboardTable(5,false)+'</div></section><section><div class="section-head"><div><h2>'+(live.length?"LIVE NOW":"UP NEXT")+'</h2><p>Scores refresh automatically.</p></div><button class="ghost" data-goto="games">ALL GAMES →</button></div><div class="game-list">'+(games.length?games.map(g=>gameCard(g.game_slot)).join(""):'<div class="empty">The playoff schedule will populate as the NFL confirms matchups and kickoff times. The projected field is loaded.</div>')+'</div><div class="section-head"><div><h2>SCORING</h2><p>Points per correct pick.</p></div></div><div class="panel"><div class="stat-pills"><span>WILD CARD <b>1 PT</b></span><span>DIVISIONAL <b>2 PTS</b></span><span>CONFERENCE <b>4 PTS</b></span><span>SUPER BOWL <b>8 PTS</b></span></div><p class="subtle">Tiebreaker: closest prediction of combined Super Bowl points.</p></div></section></div>';
  }
  function bracketTeamButton(t,selected,disabled,slot){
    if(!t)return '<div class="visual-team empty-team"><span class="seed">—</span><span class="team-meta"><b>AWAITING WINNER</b><small>Pick previous round</small></span></div>';
    const active=selected===t.team_id;
    return '<button type="button" class="visual-team '+(active?'picked':'')+'" data-pick-team="'+slot+'" data-team-id="'+t.team_id+'" '+(disabled?'disabled':'')+'>'+logo(t.team_id,true)+'<span class="seed">#'+(t.seed||'?')+'</span><span class="team-meta"><b>'+esc(t.abbreviation)+'</b><small>'+esc(t.record||t.name)+'</small></span><span class="team-check">'+(active?'✓':'')+'</span></button>';
  }
  function bracketGameCard(slot,round,label,conf,uid,own){
    const selected=pick(uid,slot),opts=candidates(slot,uid),g=game(slot);
    const disabled=!own||(locked()&&!s.profile?.is_admin);
    const top=opts[0]||null, bottom=opts[1]||null;
    const status=g?.status==="final"?(selected===g.winner_team_id?"CORRECT":"FINAL"):"";
    return '<article class="visual-game '+(selected?'has-pick':'')+'"><div class="visual-game-head"><span>'+esc(label)+'</span><span>+'+POINTS[round]+' PT'+(POINTS[round]===1?'':'S')+'</span></div>'+bracketTeamButton(top,selected,disabled,slot)+ '<div class="visual-divider">VS</div>'+bracketTeamButton(bottom,selected,disabled,slot)+(status?'<div class="visual-game-status">'+status+'</div>':'')+'</article>';
  }
  function conferenceBracket(conf,uid,own){
    const team1=s.teams.find(t=>t.conference===conf&&t.seed===1);
    const prefix=conf+'_';
    const wc=[['WC_2_7','2 vs 7'],['WC_3_6','3 vs 6'],['WC_4_5','4 vs 5']];
    return '<section class="conference-bracket '+conf.toLowerCase()+'"><div class="conference-title"><h3>'+conf+'</h3><span>NO. 1 SEED EARNS A BYE</span></div><div class="conference-columns">'+
      '<div class="bracket-round-col"><div class="bracket-col-title">WILD CARD</div><div class="bye-card">'+logo(team1?.team_id,true)+'<span><b>#1 '+esc(team1?.abbreviation||'TBD')+'</b><small>FIRST-ROUND BYE</small></span></div>'+wc.map(([suffix,label])=>bracketGameCard(prefix+suffix,1,label,conf,uid,own)).join('')+'</div>'+
      '<div class="bracket-round-col"><div class="bracket-col-title">DIVISIONAL</div>'+bracketGameCard(prefix+'DIV_TOP',2,'TOP SEED GAME',conf,uid,own)+bracketGameCard(prefix+'DIV_OTHER',2,'WILD CARD WINNERS',conf,uid,own)+'</div>'+
      '<div class="bracket-round-col"><div class="bracket-col-title">CONFERENCE</div>'+bracketGameCard(prefix+'CHAMP',3,'CHAMPIONSHIP',conf,uid,own)+'</div></div></section>';
  }
  function bracket(){
    const uid=s.viewUser||s.user.id,own=uid===s.user.id,who=profile(uid);
    if(!own&&!locked())return '<div class="empty">Other players’ brackets stay hidden until the first playoff kickoff.</div>';
    const be=entry(uid),tie=be?.super_bowl_total??"";
    const editable=own&&(!locked()||s.profile?.is_admin);
    return '<div class="section-head"><div><h2>'+(own?"YOUR PLAYOFF BRACKET":esc(who?.display_name||"PLAYER")+"'S BRACKET")+'</h2><p>'+(own?(locked()?"Your selections are final.":"Select a winner in each matchup. Winners advance as you build your bracket."):"Full bracket and results.")+'</p></div><span class="badge">'+(locked()?"LOCKED":"EDITABLE UNTIL KICKOFF")+'</span></div>'+
      '<div class="bracket-legend"><span><i class="legend-dot picked-dot"></i> YOUR PICK</span><span><i class="legend-dot"></i> AVAILABLE TEAM</span><span class="subtle">Seeds and teams are current projections, not clinched playoff positions.</span></div>'+
      '<div class="visual-bracket"><div class="conference-pair">'+conferenceBracket("AFC",uid,own)+conferenceBracket("NFC",uid,own)+'</div>'+
      '<section class="super-bowl-bracket"><div class="bracket-col-title">SUPER BOWL LXI</div>'+bracketGameCard("SUPER_BOWL",4,"CHAMPIONSHIP GAME","SB",uid,own)+'</section></div>'+
      '<section class="panel tiebreak-panel"><div class="panel-title"><h3>SUPER BOWL TIEBREAKER</h3><span class="badge">CLOSEST WINS</span></div><p class="subtle">Predict the combined points scored by both teams in Super Bowl LXI.</p><div class="pick-row"><div><div class="slot-label">TOTAL COMBINED POINTS</div><div class="slot-detail">Example: 47 points.</div></div>'+(editable?'<input id="superBowlTotal" type="number" min="0" max="120" placeholder="e.g. 47" value="'+esc(tie)+'">':'<b class="pts">'+esc(tie||"—")+'</b>')+'<div class="pts">TIEBREAK</div></div></section>'+
      (own?'<div class="save-row"><p id="pickSaveMessage">Picks remain private until the lock time.</p><button class="btn btn-save" id="saveBracketBtn" '+(locked()&&!s.profile?.is_admin?"disabled":"")+'>SAVE BRACKET ✓</button></div>':'<button class="ghost" data-goto="leaderboard">← BACK TO STANDINGS</button>');
  }
  function gamesPage(){
    return '<div class="section-head"><div><h2>PLAYOFF GAME CENTER</h2><p>Live scores, completed results, and league pick percentages.</p></div><span class="badge">AUTO REFRESH</span></div>'+[1,2,3,4].map(r=>'<section class="round-block"><div class="round-heading"><span class="round-number">'+r+'</span><h3>'+ROUNDS[r]+'</h3><span>+'+POINTS[r]+' PTS</span></div><div class="grid-two">'+SLOTS.filter(x=>x[1]===r).map(x=>gameCard(x[0])).join("")+'</div></section>').join("");
  }
  function leaderboardPage(){
    if(!locked())return '<div class="section-head"><div><h2>LEAGUE ROSTER</h2><p>Everyone who has joined the pool and their bracket submission progress.</p></div><span class="badge">'+s.profiles.length+' JOINED</span></div><div class="panel">'+poolTable(s.profiles.length,true)+'</div>';
    const rows=standings(),sb=game("SUPER_BOWL");
    return '<div class="section-head"><div><h2>LEAGUE LEADERBOARD</h2><p>Tap any player to open their full bracket.</p></div><span class="badge live">LIVE STANDINGS</span></div><div class="panel"><table class="leader-table"><thead><tr><th>RANK</th><th>PLAYER</th><th>CHAMPION</th><th>RECORD</th><th>POINTS</th><th>TIEBREAK</th></tr></thead><tbody>'+rows.map((p,i)=>'<tr class="clickable" data-player="'+p.user_id+'"><td><span class="rank '+(i===0?"first":"")+'">'+String(i+1).padStart(2,"0")+'</span></td><td><span class="player-name">'+esc(p.display_name)+' '+(p.user_id===s.user.id?'<span class="badge">YOU</span>':'')+'</span></td><td>'+championCell(p.user_id)+'</td><td class="subtle">'+p.correct+'-'+(p.finals-p.correct)+'</td><td class="points">'+p.points+'</td><td class="subtle">'+(p.distance!=null?p.distance+" pts off":(p.entry?.super_bowl_total!=null?p.entry.super_bowl_total+" predicted":"—"))+'</td></tr>').join("")+'</tbody></table><p class="subtle">'+(sb?.status==="final"?"Tiebreaker is distance from actual combined Super Bowl points.":"Tiebreaker prediction shown until the Super Bowl is final.")+'</p></div>';
  }
  function adminPage(){
    if(!s.profile?.is_admin)return '<div class="empty">Administrator access required.</div>';
    const localLock=new Date(new Date(lockAt()).getTime()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
    const members=s.profiles.map(p=>'<div class="admin-row member-row"><input type="text" maxlength="24" value="'+esc(p.display_name)+'" data-profile-name="'+p.user_id+'" aria-label="Display name"><span class="subtle">'+(p.is_admin?'ADMIN':'MEMBER')+'</span><button data-save-profile="'+p.user_id+'">SAVE</button>'+(p.user_id===s.user.id?'<span class="badge">YOU</span>':'<button data-toggle-admin="'+p.user_id+'" data-next-admin="'+(!p.is_admin)+'">'+(p.is_admin?'REMOVE ADMIN':'MAKE ADMIN')+'</button>')+'</div>').join("");
    return '<div class="section-head"><div><h2>LEAGUE CONTROL ROOM</h2><p>Manage members, seeds, lock time, and game results.</p></div><span class="badge">ADMIN</span></div>'+
      '<section class="panel"><div class="panel-title"><h3>MEMBERS & ACCESS</h3><span class="subtle">'+s.profiles.length+' registered</span></div>'+members+'</section>'+
      '<section class="panel" style="margin-top:15px"><div class="panel-title"><h3>LOCKOUT SETTINGS</h3><span class="subtle">Server-enforced cutoff</span></div><p class="subtle">Current deadline: '+esc(ctDate(lockAt()))+'. Changing this updates the database lock for everyone.</p><div class="admin-row"><input id="lockAtInput" type="datetime-local" value="'+localLock+'"><button id="saveLockBtn">UPDATE LOCK</button></div></section>'+
      '<div class="admin-grid" style="margin-top:15px"><section class="panel"><div class="panel-title"><h3>PROJECTED PLAYOFF FIELD</h3><span class="subtle">Edit seed</span></div>'+s.teams.map(t=>'<div class="admin-row"><span class="team-line">'+logo(t.team_id,true)+'<span class="team-meta"><b>'+esc(t.name)+'</b><small>'+t.conference+' • '+t.abbreviation+'</small></span></span><input aria-label="seed" type="number" min="1" max="7" value="'+(t.seed||"")+'" data-seed="'+t.team_id+'"><button data-save-team="'+t.team_id+'">SAVE</button></div>').join("")+'</section>'+
      '<section class="panel"><div class="panel-title"><h3>MANUAL GAME CORRECTIONS</h3><span class="subtle">Optional override</span></div>'+s.games.map(g=>'<div class="admin-row"><span><b>'+esc(g.game_slot.replaceAll("_"," "))+'</b><small class="subtle">'+esc(teamName(g.home_team_id))+' vs '+esc(teamName(g.away_team_id))+'</small></span><input type="number" min="0" placeholder="Home" value="'+(g.home_score??"")+'" data-score="'+g.game_slot+'" data-side="home"><input type="number" min="0" placeholder="Away" value="'+(g.away_score??"")+'" data-score="'+g.game_slot+'" data-side="away"></div><button class="ghost" data-save-game="'+g.game_slot+'">SAVE RESULT</button>').join("")+'</section></div>';
  }
  function render(){
    if(!s.user)return;
    const fn={overview,bracket,games:gamesPage,leaderboard:leaderboardPage,admin:adminPage};
    $("pageContent").innerHTML=(fn[s.page]||overview)();
    document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.page===s.page));
    document.querySelectorAll("[data-goto]").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.goto)));
    document.querySelectorAll("[data-player]").forEach(b=>b.addEventListener("click",()=>setPage("bracket",b.dataset.player)));
    document.querySelectorAll("[data-pick]").forEach(sel=>sel.addEventListener("change",()=>{const old=s.picks.find(p=>p.user_id===s.user.id&&p.game_slot===sel.dataset.pick);if(old)old.team_id=sel.value;else s.picks.push({user_id:s.user.id,game_slot:sel.dataset.pick,team_id:sel.value});render();}));
    document.querySelectorAll("[data-pick-team]").forEach(btn=>btn.addEventListener("click",()=>{const slot=btn.dataset.pickTeam,id=btn.dataset.teamId,old=s.picks.find(p=>p.user_id===s.user.id&&p.game_slot===slot);if(old)old.team_id=id;else s.picks.push({user_id:s.user.id,game_slot:slot,team_id:id});render();}));
    $("saveBracketBtn")?.addEventListener("click",saveBracket);
    document.querySelectorAll("[data-save-team]").forEach(b=>b.addEventListener("click",()=>saveTeam(b.dataset.saveTeam)));
    document.querySelectorAll("[data-save-game]").forEach(b=>b.addEventListener("click",()=>saveGame(b.dataset.saveGame)));
    document.querySelectorAll("[data-toggle-admin]").forEach(b=>b.addEventListener("click",()=>saveAdminRole(b.dataset.toggleAdmin,b.dataset.nextAdmin==="true")));
    document.querySelectorAll("[data-save-profile]").forEach(b=>b.addEventListener("click",()=>saveProfileName(b.dataset.saveProfile)));
    $("saveLockBtn")?.addEventListener("click",saveLock);
  }
  function setPage(page,uid){s.page=page;s.viewUser=uid||(page==="bracket"?s.user.id:null);render();window.scrollTo({top:0,behavior:"smooth"});}
  async function saveBracket(){
    if(locked()&&!s.profile?.is_admin){notify("The bracket is locked.");load();return;}
    const rows=SLOTS.map(x=>({game_slot:x[0],team_id:pick(s.user.id,x[0])})).filter(x=>x.team_id);
    const val=$("superBowlTotal")?.value;
    if(val!==""&&(Number(val)<0||Number(val)>120||!Number.isInteger(Number(val)))){notify("Enter a valid combined score from 0 to 120.");return;}
    const btn=$("saveBracketBtn");btn.disabled=true;btn.textContent="SAVING…";
    try{
      const result=await db.rpc("save_survivor_bracket",{p_picks:rows,p_super_bowl_total:val===""?null:Number(val)});
      if(result.error)throw result.error;
      notify("Bracket saved. Picks remain private until lock.");await load();
    }catch(e){console.error(e);notify("Save failed: "+e.message);}
    finally{btn.disabled=locked()&&!s.profile?.is_admin;btn.textContent="SAVE BRACKET ✓";}
  }
  async function saveTeam(id){
    const seed=Number(document.querySelector('[data-seed="'+id+'"]').value);
    if(!Number.isInteger(seed)||seed<1||seed>7){notify("Seed must be 1–7.");return;}
    const r=await db.from("teams").update({seed:seed,is_projected:false,updated_at:new Date().toISOString()}).eq("team_id",id);
    if(r.error){notify("Team update failed: "+r.error.message);return;}notify("Team seed updated.");load();
  }
  async function saveProfileName(uid){
    const name=document.querySelector('[data-profile-name="'+uid+'"]').value.trim();
    if(name.length<2||name.length>24){notify("Display names must be 2–24 characters.");return;}
    const r=await db.from("profiles").update({display_name:name}).eq("user_id",uid);
    if(r.error){notify("Profile update failed: "+r.error.message);return;}notify("Display name updated.");load();
  }
  async function saveAdminRole(uid,isAdmin){
    const r=await db.from("profiles").update({is_admin:isAdmin}).eq("user_id",uid);
    if(r.error){notify("Role update failed: "+r.error.message);return;}notify(isAdmin?"League admin added.":"League admin removed.");load();
  }
  async function saveLock(){
    const value=$("lockAtInput")?.value;
    if(!value){notify("Choose a lock date and time.");return;}
    const timestamp=new Date(value).toISOString();
    const r=await db.from("league_settings").update({lock_at:timestamp,updated_at:new Date().toISOString()}).eq("id",true);
    if(r.error){notify("Lock update failed: "+r.error.message);return;}notify("League lock time updated.");load();
  }
  async function saveGame(slot){
    const home=Number(document.querySelector('[data-score="'+slot+'"][data-side="home"]').value),away=Number(document.querySelector('[data-score="'+slot+'"][data-side="away"]').value),g=game(slot);
    if(!Number.isInteger(home)||!Number.isInteger(away)||home<0||away<0){notify("Enter both scores.");return;}
    const winner=home===away?null:(home>away?g.home_team_id:g.away_team_id);
    const r=await db.from("games").update({home_score:home,away_score:away,winner_team_id:winner,status:"final",updated_at:new Date().toISOString()}).eq("game_slot",slot);
    if(r.error){notify("Result update failed: "+r.error.message);return;}notify("Game result updated.");load();
  }
  function countdown(){
    const ms=new Date(lockAt()).getTime()-Date.now();
    if(ms<=0){$("countdown").textContent="BRACKET LOCKED";if(!s.lockWas){s.lockWas=true;load();}return;}
    const d=Math.floor(ms/86400000),h=Math.floor(ms%86400000/3600000),m=Math.floor(ms%3600000/60000);
    $("countdown").textContent=d+"D "+String(h).padStart(2,"0")+"H "+String(m).padStart(2,"0")+"M";
    $("lockDate").textContent=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(lockAt()))+" CT";
  }
  function authTab(mode){document.querySelectorAll(".auth-tab").forEach(b=>b.classList.toggle("active",b.dataset.auth===mode));$("loginForm").classList.toggle("hidden",mode!=="login");$("signupForm").classList.toggle("hidden",mode!=="signup");}
  async function showSession(session){
    s.user=session?.user||null;$("authView").classList.toggle("hidden",!!s.user);$("appView").classList.toggle("hidden",!s.user);$("signOutBtn").classList.toggle("hidden",!s.user);
    if(s.user){await load();subscribe();setPage("overview");}else if(s.channel){db.removeChannel(s.channel);s.channel=null;}
  }
  document.querySelectorAll(".auth-tab").forEach(b=>b.addEventListener("click",()=>authTab(b.dataset.auth)));
  function survivorAuthEmail(name){const slug=String(name||"").trim().toLowerCase().replace(/[^a-z0-9]/g,"");return slug?"chalupaff-survivor-"+slug+"@gmail.com":"";}
  $("loginForm").addEventListener("submit",async e=>{e.preventDefault();$("loginMessage").textContent="Signing in…";const loginName=$("loginEmail").value.trim();const email=loginName.includes("@")?loginName:survivorAuthEmail(loginName);const r=await db.auth.signInWithPassword({email,password:$("loginPassword").value});$("loginMessage").textContent=r.error?"Could not sign in. Check your display name and password.":"";if(!r.error)showSession(r.data.session);});
  $("signupForm").addEventListener("submit",async e=>{e.preventDefault();const message=$("signupMessage"),btn=$("signupForm").querySelector('button[type="submit"]');message.textContent="Creating account…";btn.disabled=true;try{const name=$("signupName").value.trim(),email=survivorAuthEmail(name);if(name.length<2||name.length>24||!email){message.textContent="Use a display name with at least one letter or number (2–24 characters).";return;}const r=await db.auth.signUp({email,password:$("signupPassword").value,options:{data:{display_name:name}}});if(r.error)throw r.error;if(r.data.session){message.textContent="Account created. Welcome!";await showSession(r.data.session);}else{message.textContent="Email confirmation is still enabled in Supabase. Turn it off in Authentication settings, then try again.";}}catch(err){console.error("Survivor signup failed:",err);message.textContent="Signup failed: "+(err?.message||String(err));}finally{btn.disabled=false;}});
  $("signOutBtn").addEventListener("click",async()=>{await db.auth.signOut();showSession(null);});
  document.querySelectorAll(".nav-btn").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.page)));
  if(!db){connection("offline");$("loginMessage").textContent="Supabase library failed to load. Refresh the page.";return;}
  db.auth.onAuthStateChange((event,session)=>{if(session?.user?.id!==s.user?.id)setTimeout(()=>showSession(session),0);});
  db.auth.getSession().then(r=>showSession(r.data.session));
  setInterval(countdown,1000);setInterval(()=>{if(s.user)load();},60000);countdown();
})();