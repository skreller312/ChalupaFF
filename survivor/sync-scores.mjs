const base = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!base || !key) throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the workflow environment.");

const headers = { apikey:key, Authorization:"Bearer "+key, "Content-Type":"application/json" };
const teamRes = await fetch(base+"/rest/v1/teams?select=team_id,conference,seed,abbreviation", {headers});
if (!teamRes.ok) throw new Error("Could not load playoff seeds: "+await teamRes.text());
const teams = await teamRes.json();
const byAbbr = new Map(teams.map(t=>[t.abbreviation,t]));
const scoreboardUrl = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=20270116-20270215&seasontype=3&limit=100";
const scoreRes = await fetch(scoreboardUrl, {headers:{"User-Agent":"ChalupaFF-PlayoffSurvivor/1.0"}});
if (!scoreRes.ok) throw new Error("ESPN scoreboard request failed: "+scoreRes.status);
const data = await scoreRes.json();
const events = data.events || [];

function roundFor(event) {
  const n = Number(event.week?.number || event.competitions?.[0]?.week?.number);
  if (n >= 19) return n <= 19 ? 1 : n === 20 ? 2 : n === 21 ? 3 : 4;
  const date = new Date(event.date);
  const month = date.getUTCMonth()+1, day = date.getUTCDate();
  if (month === 1 && day <= 20) return 1;
  if (month === 1 && day <= 27) return 2;
  if (month === 1) return 3;
  return 4;
}
function slotFor(event, competitors) {
  const round = roundFor(event);
  const ids = competitors.map(c=>c.team.abbreviation);
  const mapped = ids.map(id=>byAbbr.get(id)).filter(Boolean);
  if (mapped.length !== 2) return null;
  const conf = mapped[0].conference;
  if (round === 4) return {slot:"SUPER_BOWL",round:4,conference:"SB"};
  if (mapped.some(t=>t.conference!==conf)) return null;
  if (round === 3) return {slot:conf+"_CHAMP",round:3,conference:conf};
  if (round === 2) return {slot:conf+(mapped.some(t=>t.seed===1)?"_DIV_TOP":"_DIV_OTHER"),round:2,conference:conf};
  const seeds = mapped.map(t=>t.seed).sort((a,b)=>a-b);
  if (seeds.some(x=>!x)) return null;
  return {slot:conf+"_WC_"+seeds[0]+"_"+seeds[1],round:1,conference:conf};
}

const rows = [];
for (const event of events) {
  const competition = event.competitions?.[0];
  const competitors = competition?.competitors || [];
  if (competitors.length !== 2) continue;
  const meta = slotFor(event,competitors);
  if (!meta) continue;
  const home = competitors.find(c=>c.homeAway==="home");
  const away = competitors.find(c=>c.homeAway==="away");
  if (!home || !away) continue;
  const homeTeam = byAbbr.get(home.team.abbreviation), awayTeam = byAbbr.get(away.team.abbreviation);
  const statusType = competition.status?.type || event.status?.type || {};
  const completed = statusType.completed === true || statusType.state === "post";
  const live = statusType.state === "in";
  const homeScore = home.score == null ? null : Number(home.score);
  const awayScore = away.score == null ? null : Number(away.score);
  const winner = completed && homeScore !== null && awayScore !== null && homeScore !== awayScore
    ? (homeScore > awayScore ? homeTeam.team_id : awayTeam.team_id) : null;
  rows.push({
    game_slot:meta.slot,round:meta.round,conference:meta.conference,
    home_team_id:homeTeam.team_id,away_team_id:awayTeam.team_id,
    kickoff_at:event.date || null,
    status:completed?"final":live?"in_progress":"scheduled",
    home_score:homeScore,away_score:awayScore,winner_team_id:winner,
    espn_event_id:event.id,updated_at:new Date().toISOString()
  });
}
if (!rows.length) {
  console.log("No postseason games found yet. No database changes made.");
  process.exit(0);
}
const upsert = await fetch(base+"/rest/v1/games?on_conflict=game_slot", {
  method:"POST",
  headers:{...headers,Prefer:"resolution=merge-duplicates,return=minimal"},
  body:JSON.stringify(rows)
});
if (!upsert.ok) throw new Error("Supabase game upsert failed: "+await upsert.text());
console.log("Synced "+rows.length+" NFL postseason game(s): "+rows.map(r=>r.game_slot+"="+r.status).join(", "));
