// Emberfall Archive — a complete roguelike deckbuilder in plain DOM.
// Climb a branching map of rooms, fight with a hand of cards against foes
// whose next move is always shown, draft new cards, buy relics, rest,
// upgrade, and face THE LAST EDITOR at the top. One run, permadeath,
// seeded so ?seed=N replays the same tower. No network, no libraries.
import { CARDS, STARTER_DECK, REWARD_POOL, ENEMIES, ENCOUNTERS, RELICS, NODE_META } from './data.js';

const app = document.getElementById('app');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const shot = params.get('shot');

// ---------- seeded rng ----------
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
let rng = mulberry32(1);
const ri = (lo,hi)=>lo+Math.floor(rng()*(hi-lo+1));
const pick = arr=>arr[Math.floor(rng()*arr.length)];
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
const esc = s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// ---------- sound (procedural, starts on first click) ----------
let AC=null;
function beep(freq,dur=.09,type='triangle',gain=.05){
  try{
    AC = AC || new (window.AudioContext||window.webkitAudioContext)();
    const o=AC.createOscillator(), g=AC.createGain();
    o.type=type; o.frequency.value=freq;
    g.gain.setValueAtTime(gain,AC.currentTime);
    g.gain.exponentialRampToValueAtTime(.0001,AC.currentTime+dur);
    o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime+dur);
  }catch(e){/* audio is optional */}
}
const sfx = {
  card:()=>beep(660,.07), hit:()=>beep(160,.13,'sawtooth',.06), block:()=>beep(320,.1,'square',.04),
  hurt:()=>beep(110,.18,'sawtooth',.07), gold:()=>{beep(990,.07);setTimeout(()=>beep(1320,.1),60)},
  win:()=>[523,659,784,1046].forEach((f,i)=>setTimeout(()=>beep(f,.16),i*110)),
  lose:()=>[392,330,262,196].forEach((f,i)=>setTimeout(()=>beep(f,.22,'sine',.06),i*150)),
};

// ---------- run state ----------
let uid = 1;
const mkCard = id=>({uid:uid++, id, upgraded:false});
function cardDef(c){
  const base = CARDS[c.id];
  return c.upgraded ? {...base, ...(base.up||{}), name:base.name+'+'} : base;
}
let S = null;
function newRun(seed){
  rng = mulberry32(seed>>>0 || 1);
  uid = 1;
  S = {
    seed, screen:'map', hp:72, maxHp:72, gold:60,
    deck: STARTER_DECK.map(mkCard), relics:[], floor:0,
    map: genMap(), at:null, combat:null, reward:null, shop:null,
    log:'The tower doors sigh open. Choose your first room.',
    kills:0, turns:0, started:Date.now(),
  };
  return S;
}
// 8 rows of rooms + boss. Every node links to 1-2 nodes in the next row.
function genMap(){
  const rows = [];
  const kinds = ['battle','battle','battle','event','shop','rest','treasure'];
  for(let r=0;r<8;r++){
    const n = r===0?3:ri(3,4), row=[];
    for(let i=0;i<n;i++){
      let type;
      if(r===0) type='battle';
      else if(r===3) type=pick(['elite','battle','event']);
      else if(r===6) type=pick(['rest','shop','elite']);
      else if(r===7) type=pick(['rest','elite','battle']);
      else type=pick(kinds);
      row.push({id:`${r}-${i}`, row:r, col:i, cols:n, type, next:[], done:false});
    }
    rows.push(row);
  }
  rows.push([{id:'boss', row:8, col:0, cols:1, type:'boss', next:[], done:false}]);
  for(let r=0;r<rows.length-1;r++){
    for(const node of rows[r]){
      const nx = rows[r+1];
      const near = nx.map((m,j)=>[Math.abs((m.col+.5)/m.cols-(node.col+.5)/node.cols),j])
                     .sort((a,b)=>a[0]-b[0]);
      node.next=[nx[near[0][1]].id];
      if(nx.length>1 && rng()<.55) node.next.push(nx[near[1][1]].id);
    }
    // make sure every next-row node is reachable from somewhere
    for(const m of rows[r+1]){
      if(!rows[r].some(n=>n.next.includes(m.id))){
        const from = rows[r][Math.min(rows[r].length-1, Math.floor(m.col*m.cols/Math.max(1,rows[r].length)))];
        from.next.push(m.id);
      }
    }
  }
  return rows;
}
const nodeById = id=>S.map.flat().find(n=>n.id===id);
function available(){
  if(!S.at) return S.map[0];
  const cur = nodeById(S.at);
  return cur.next.map(nodeById).filter(n=>!n.done);
}
const hasRelic = id=>S.relics.includes(id);

// ---------- combat ----------
function startCombat(kind){
  const group = pick(ENCOUNTERS[kind]);
  const scale = 1 + S.floor*0.045;
  const enemies = group.map((id,i)=>{
    const d = ENEMIES[id];
    const hp = Math.round(ri(d.hp[0],d.hp[1])*scale);
    return {id, name:d.name, art:d.art, hp, maxHp:hp, block:0, strength:0,
            vuln:0, weak:0, moveIdx:ri(0,d.moves.length-1), moves:d.moves, key:i};
  });
  S.combat = {
    kind, enemies, turn:1, energy:3, block:0, strength:0, thorns:0,
    regen:0, blockPerTurn:0, selected:null,
    drawPile: shuffle(S.deck.map(c=>({...c}))), hand:[], discard:[], exhaust:[],
  };
  if(hasRelic('stonepage')) S.combat.block += 8;
  if(hasRelic('thornpin')) S.combat.thorns += 2;
  if(hasRelic('quill')) S.combat.strength += 1;
  if(hasRelic('inkwell')) S.combat.energy += 1;
  drawCards(5 + (hasRelic('brasskey')?1:0));
  S.screen='combat';
  S.log = kind==='boss' ? 'THE LAST EDITOR rises from a throne of rejected drafts.'
        : kind==='elite' ? 'An elite guardian bars the stair. Riches if you win.'
        : 'Foes stir between the stacks. Their intent is shown above them.';
  render();
}
function intentOf(e){
  const m = e.moves[e.moveIdx % e.moves.length];
  if(m[0]==='atk') return {cls:'', label:`⚔ ${Math.max(0,Math.floor((m[1]+e.strength)*(e.weak?0.75:1)))}`, move:m};
  if(m[0]==='multi') return {cls:'', label:`⚔ ${Math.max(0,Math.floor((m[1]+e.strength)*(e.weak?0.75:1)))}×${m[2]}`, move:m};
  if(m[0]==='def') return {cls:'def', label:`🛡 ${m[1]}`, move:m};
  if(m[0]==='buf') return {cls:'buf', label:`✦ +${m[1]} Strength`, move:m};
  return {cls:'buf', label:'💧 Weakens you', move:m};
}
function drawCards(n){
  const c = S.combat;
  for(let i=0;i<n;i++){
    if(!c.drawPile.length){
      if(!c.discard.length) break;
      c.drawPile = shuffle(c.discard); c.discard=[];
      S.log='Discard pile shuffled back into your deck.';
    }
    if(c.hand.length<10) c.hand.push(c.drawPile.pop());
  }
}
function damageEnemy(e, raw){
  let dmg = raw;
  if(e.vuln>0) dmg = Math.floor(dmg*1.5);
  const blocked = Math.min(e.block, dmg);
  e.block -= blocked; dmg -= blocked;
  e.hp -= dmg;
  floatText(e, dmg>0?`-${dmg}`:'BLOCKED');
  if(dmg>0) sfx.hit(); else sfx.block();
  return dmg;
}
function damagePlayer(raw){
  const c = S.combat;
  const blocked = Math.min(c.block, raw);
  c.block -= blocked;
  const dmg = raw - blocked;
  S.hp -= dmg;
  if(dmg>0) sfx.hurt(); else if(raw>0) sfx.block();
  return dmg;
}
function playCard(handIdx, targetKey){
  const c = S.combat;
  const card = c.hand[handIdx];
  if(!card) return;
  const d = cardDef(card);
  if(d.cost > c.energy){ S.log='Not enough Energy for that card.'; render(); return; }
  const alive = c.enemies.filter(e=>e.hp>0);
  if(d.target==='one' && targetKey==null && alive.length>1){
    c.selected = handIdx;
    S.log = `Choose a target for ${d.name}.`;
    render(); return;
  }
  c.energy -= d.cost;
  c.hand.splice(handIdx,1);
  c.selected = null;
  sfx.card();
  const target = d.target==='one'
    ? (c.enemies.find(e=>e.key===targetKey && e.hp>0) || alive[0]) : null;
  const hits = d.hits||1;
  if(d.dmg){
    for(let h=0;h<hits;h++){
      const targets = d.target==='all' ? c.enemies.filter(e=>e.hp>0) : [target].filter(Boolean);
      for(const e of targets){
        let dmg = d.dmg + c.strength;
        if(c.weakActive) dmg = Math.floor(dmg*0.75);
        if(d.bonusLow && e.hp < e.maxHp/2) dmg += d.bonusLow;
        damageEnemy(e, dmg);
      }
    }
  }
  if(d.vuln && target){ target.vuln += d.vuln; }
  if(d.weak){ for(const e of c.enemies.filter(e=>e.hp>0)) e.weak += d.weak; }
  if(d.block){ c.block += d.block; sfx.block(); }
  if(d.strength) c.strength += d.strength;
  if(d.thorns) c.thorns += d.thorns;
  if(d.regen) c.regen += d.regen;
  if(d.blockPerTurn) c.blockPerTurn += d.blockPerTurn;
  if(d.energy) c.energy += d.energy;
  if(d.heal) S.hp = Math.min(S.maxHp, S.hp + d.heal);
  if(d.selfDmg) S.hp -= d.selfDmg;
  if(d.draw) drawCards(d.draw);
  // Powers stay in effect for the whole fight, so the card itself exhausts:
  // it can never be reshuffled and replayed to stack its effect.
  (d.exhaust || d.type==='pwr' ? c.exhaust : c.discard).push(card);
  S.log = `You play ${d.name}.`;
  afterAction();
}
function afterAction(){
  const c = S.combat;
  if(S.hp<=0){ S.hp=0; S.screen='defeat'; sfx.lose(); render(); return; }
  if(c.enemies.every(e=>e.hp<=0)){ winCombat(); return; }
  render();
}
function endTurn(){
  const c = S.combat;
  c.discard.push(...c.hand); c.hand=[]; c.selected=null;
  for(const e of c.enemies.filter(e=>e.hp>0)){
    e.block = 0; // enemy Block fades at the start of its turn, like the player's
    const m = intentOf(e).move;
    if(m[0]==='atk' || m[0]==='multi'){
      const times = m[0]==='multi' ? m[2] : 1;
      for(let i=0;i<times;i++){
        const raw = Math.max(0, Math.floor((m[1]+e.strength)*(e.weak?0.75:1)));
        damagePlayer(raw);
        if(c.thorns>0){ e.hp -= c.thorns; floatText(e,`🌹-${c.thorns}`); }
        if(S.hp<=0 || e.hp<=0) break; // thorns can kill mid-flurry: no more hits
      }
      S.log = `${e.name} attacks!`;
    } else if(m[0]==='def'){ e.block += m[1]; S.log=`${e.name} braces behind its pages.`; }
    else if(m[0]==='buf'){ e.strength += m[1]; S.log=`${e.name} grows bolder (+${m[1]} Strength).`; }
    else { c.weakNext = true; S.log=`${e.name} dampens your flame — your attacks weaken next turn.`; }
    e.moveIdx++;
    if(e.vuln>0) e.vuln--;
    if(e.weak>0) e.weak--;
    if(S.hp<=0) break;
  }
  if(S.hp<=0){ S.hp=0; S.screen='defeat'; sfx.lose(); render(); return; }
  if(c.enemies.every(e=>e.hp<=0)){ winCombat(); return; }
  c.turn++; S.turns++;
  c.block = c.blockPerTurn;
  if(c.regen) S.hp = Math.min(S.maxHp, S.hp + c.regen);
  // Weak applied during the enemy phase bites for exactly the coming turn.
  c.weakActive = !!c.weakNext; c.weakNext = false;
  if(c.weakActive) S.log+=' Your flame is dampened: attacks deal 25% less this turn.';
  c.energy = 3;
  drawCards(5);
  render();
}
function winCombat(){
  const kind = S.combat.kind;
  S.kills += S.combat.enemies.length;
  S.combat = null;
  if(hasRelic('emberheart')) S.hp = Math.min(S.maxHp, S.hp+6);
  if(kind==='boss'){ S.screen='victory'; sfx.win(); render(); return; }
  let gold = kind==='elite' ? ri(45,70) : ri(16,32);
  if(hasRelic('coinpurse')) gold = Math.round(gold*1.25);
  S.gold += gold; sfx.gold();
  const offers = shuffle([...REWARD_POOL]).slice(0,3).map(mkCard);
  let relic = null;
  if(kind==='elite'){
    const left = Object.keys(RELICS).filter(id=>!hasRelic(id));
    if(left.length){ relic = pick(left); S.relics.push(relic); applyRelic(relic); }
  }
  S.reward = {gold, offers, relic, kind};
  S.screen='reward';
  render();
}
function applyRelic(id){
  if(id==='lantern'){ S.maxHp+=12; S.hp=Math.min(S.maxHp,S.hp+12); }
}

// ---------- rooms ----------
function enterNode(node){
  S.at = node.id; node.done = true; S.floor = node.row+1;
  beep(440,.08);
  if(node.type==='battle'||node.type==='elite'||node.type==='boss') startCombat(node.type);
  else if(node.type==='rest'){ S.screen='rest'; render(); }
  else if(node.type==='treasure'){
    const left = Object.keys(RELICS).filter(id=>!hasRelic(id));
    if(left.length){ const r=pick(left); S.relics.push(r); applyRelic(r); S.reward={gold:0,offers:[],relic:r,kind:'treasure'}; }
    else { S.gold+=60; S.reward={gold:60,offers:[],relic:null,kind:'treasure'}; }
    S.screen='reward'; render();
  }
  else if(node.type==='shop'){
    S.shop = {
      cards: shuffle([...REWARD_POOL]).slice(0,3).map(id=>({card:mkCard(id), price:ri(45,85), sold:false})),
      relic: (()=>{const left=Object.keys(RELICS).filter(id=>!hasRelic(id));
                    return left.length?{id:pick(left),price:140,sold:false}:null})(),
      healPrice:50, removePrice:75,
    };
    S.screen='shop'; render();
  }
  else { S.screen='event'; S.event = pick(EVENTS); render(); }
}
const EVENTS = [
  { art:'🕯', title:'A Candle That Remembers',
    text:'A candle burns with a blue flame. Whisper a memory into it, and it may burn brighter — or take the memory as payment.',
    choices:[
      {label:'Whisper a triumph', sub:'Heal 14 HP', fn:()=>{S.hp=Math.min(S.maxHp,S.hp+14);return 'The flame flares gold. You feel mended.'}},
      {label:'Whisper a secret', sub:'Gain 55 gold, lose 6 HP', fn:()=>{S.gold+=55;S.hp-=6;return 'Coins spill from the wax. Something of you stays behind.'}},
      {label:'Walk away', sub:'Nothing happens', fn:()=>'You leave the candle to its remembering.'},
    ]},
  { art:'📖', title:'The Self-Writing Book',
    text:'A book is writing itself, one line ahead of your thoughts. The next line is about a card you have never seen.',
    choices:[
      {label:'Read the line', sub:'Add a random card to your deck', fn:()=>{const c=mkCard(pick(REWARD_POOL));S.deck.push(c);return `The book gives you ${cardDef(c).name}.`}},
      {label:'Tear out the page', sub:'Remove a random card from your deck', fn:()=>{const i=ri(0,S.deck.length-1);const [c]=S.deck.splice(i,1);return `You tear out ${cardDef(c).name}. The deck feels lighter.`}},
      {label:'Close the book', sub:'Gain 30 gold', fn:()=>{S.gold+=30;return 'A pressed coin falls from the cover.'}},
    ]},
  { art:'🦉', title:'The Tolling Owl',
    text:'An owl the size of a wardrobe blocks the stair. "A toll," it hoots, "in coin, in blood, or in wit."',
    choices:[
      {label:'Pay in coin', sub:'Lose 40 gold, gain a relic', fn:()=>{
          if(S.gold<40) return 'You cannot pay. The owl shrugs and lets you pass anyway.';
          S.gold-=40; const left=Object.keys(RELICS).filter(id=>!hasRelic(id));
          if(!left.length) return 'The owl takes your coin and bows.';
          const r=pick(left); S.relics.push(r); applyRelic(r);
          return `The owl drops ${RELICS[r].name} at your feet.`}},
      {label:'Pay in blood', sub:'Lose 8 HP, upgrade a random card', fn:()=>{
          S.hp-=8; const plain=S.deck.filter(c=>!c.upgraded);
          if(plain.length){const c=pick(plain);c.upgraded=true;return `It pecks once. ${cardDef(c).name} glows, improved.`}
          return 'It pecks once. Nothing improves but your resolve.'}},
      {label:'Pay in wit', sub:'50%: heal 12 HP. Else lose 6 HP', fn:()=>{
          if(rng()<.5){S.hp=Math.min(S.maxHp,S.hp+12);return 'The owl laughs until it cries. You feel wonderful.'}
          S.hp-=6; return 'The owl is not amused. Neither are its talons.'}},
    ]},
];

// ---------- floating damage numbers ----------
function floatText(enemy, text){
  requestAnimationFrame(()=>{
    const el = document.querySelector(`[data-enemy="${enemy.key}"]`);
    if(!el) return;
    const f = document.createElement('div');
    f.className='float'; f.textContent=text;
    const r = el.getBoundingClientRect();
    f.style.left=(r.left+r.width/2-20)+'px'; f.style.top=(r.top+30)+'px';
    f.style.position='fixed';
    document.body.appendChild(f);
    el.classList.add('shake');
    setTimeout(()=>f.remove(),1000);
  });
}

// ---------- rendering ----------
function topbar(){
  const relics = S.relics.map(id=>`<div class="relic" title="${esc(RELICS[id].name)} — ${esc(RELICS[id].text)}">${RELICS[id].art}</div>`).join('');
  return `<div class="topbar">
    <span class="brand">EMBERFALL ARCHIVE</span>
    <span class="pill">🧙 Archivist</span>
    <div class="hpbar"><i style="width:${Math.max(0,S.hp/S.maxHp*100)}%"></i></div>
    <span class="pill">❤ <b>${S.hp}/${S.maxHp}</b></span>
    <span class="pill">🪙 <b>${S.gold}</b> gold</span>
    <span class="pill">🃏 Deck <b>${S.deck.length}</b></span>
    <span class="pill">🏯 Floor <b>${Math.min(9,S.floor)}/9</b></span>
    <div class="spacer"></div><div class="relics">${relics}</div>
    <button class="btn ghost" data-act="deck">View deck (D)</button>
  </div>`;
}
function cardHTML(card, opts={}){
  const d = cardDef(card);
  const dis = opts.disabled ? 'disabled' : '';
  const sel = opts.selected ? 'selected' : '';
  return `<button class="card ${d.type} ${card.upgraded?'upgraded':''} ${sel}" ${dis}
    ${opts.act?`data-act="${opts.act}" data-i="${opts.i}"`:''} title="${esc(d.name)}">
    <span class="cost">${d.cost}</span><h4>${esc(d.name)}</h4>
    <div class="art">${d.art}</div>
    <div class="type">${d.type==='atk'?'Attack':d.type==='skl'?'Skill':'Power'}${d.exhaust||d.type==='pwr'?' · Exhaust':''}</div>
    <p>${esc(d.text(d))}</p>
    ${opts.hot?`<span class="hot">${opts.hot}</span>`:''}
  </button>`;
}
function badges(list){
  return `<div class="badges">${list.filter(Boolean).map(b=>`<span class="badge ${b[1]||''}">${b[0]}</span>`).join('')}</div>`;
}
function render(){
  if(!S){ renderTitle(); return; }
  statusEl.textContent = S.log||'';
  ({map:renderMap, combat:renderCombat, reward:renderReward, rest:renderRest,
    shop:renderShop, event:renderEvent, victory:()=>renderEnd(true),
    defeat:()=>renderEnd(false)}[S.screen]||renderMap)();
  if(shot) window.__shotReady = true;
}
function renderTitle(){
  app.innerHTML = `<div class="screen"><div class="title-wrap"><div class="title-card">
    <div class="kicker">A roguelike deckbuilder</div>
    <h1>EMBER<span class="fall">FALL</span><br>ARCHIVE</h1>
    <p class="tagline">The tower-library is burning from the top down. Climb nine floors of
    living books, build a deck from their pages, and defeat THE LAST EDITOR before your story ends.</p>
    <div class="title-feats">
      <div class="feat"><h3>🗺 Choose your path</h3><p>A branching map of battles, elites, shops, rests and strange events. Every run, a new tower.</p></div>
      <div class="feat"><h3>🃏 Build the deck</h3><p>24 cards to draft, upgrade and thin. Energy, Block, Strength, Vulnerable, Powers and relics.</p></div>
      <div class="feat"><h3>👁 Read their intent</h3><p>Every foe telegraphs its next move. Block the big hit, punish the buff, survive the boss.</p></div>
    </div>
    <button class="btn" data-act="start">▶ Begin the climb</button>
    <button class="btn ghost" data-act="how">How to play</button>
    <p class="keys">Mouse or keys 1–9 to play cards · E end turn · D view deck · Seed ${params.get('seed')||'random'}</p>
  </div></div></div>`;
  if(shot) window.__shotReady = true;
}
function renderMap(){
  const avail = new Set(available().map(n=>n.id));
  const pos = n=>({x:8+ (n.row/8)*84, y: n.cols===1?50:14+(n.col/(n.cols-1))*72});
  let lines='';
  for(const n of S.map.flat()) for(const nx of n.next){
    const a=pos(n), b=pos(nodeById(nx));
    const hot = avail.has(nx) && (S.at===n.id || !S.at);
    lines += `<line x1="${a.x}%" y1="${a.y}%" x2="${b.x}%" y2="${b.y}%"
      stroke="${hot?'#ffb347':'#46538c'}" stroke-width="${hot?3:2}" stroke-dasharray="${hot?'':'6 6'}" opacity=".8"/>`;
  }
  const nodes = S.map.flat().map(n=>{
    const p=pos(n), meta=NODE_META[n.type];
    const cls = n.done?'done':avail.has(n.id)?'avail':'';
    return `<button class="node ${cls} ${n.type==='boss'?'boss':''}" data-act="node" data-id="${n.id}"
      ${avail.has(n.id)?'':'disabled'} style="left:${p.x}%;top:${p.y}%"
      title="${meta.label}">${n.done?'✓':meta.icon}<small>${meta.label}</small></button>`;
  }).join('');
  app.innerHTML = `<div class="screen">${topbar()}
    <div class="map-wrap">
      <div class="map-title"><h2>${S.at?'The stair winds upward…':'Choose your first room'}</h2>
      <p>${esc(S.log)}</p></div>
      <svg class="map-svg">${lines}</svg>${nodes}
    </div></div>`;
}
function renderCombat(){
  const c = S.combat;
  const enemies = c.enemies.map(e=>{
    const intent = e.hp>0 ? intentOf(e) : null;
    const targetable = c.selected!=null && e.hp>0;
    return `<button class="enemy ${targetable?'targetable':''}" data-enemy="${e.key}"
      data-act="target" data-i="${e.key}" ${e.hp<=0?'disabled style="opacity:.25"':''}>
      ${intent?`<span class="intent ${intent.cls}">${intent.label}</span>`:'<span class="intent def">defeated</span>'}
      <div class="enemy-art">${e.art}</div>
      <div class="nameplate"><h3>${esc(e.name)}</h3>
        <div class="hpbar"><i style="width:${Math.max(0,e.hp/e.maxHp*100)}%"></i></div>
        <div>❤ ${Math.max(0,e.hp)}/${e.maxHp}</div>
        ${badges([e.block&&[`🛡 ${e.block} Block`,'block'], e.strength&&[`✦ +${e.strength} Strength`,'buff'],
                  e.vuln&&[`🔍 Vulnerable ${e.vuln}`,'debuff'], e.weak&&[`💧 Weak ${e.weak}`,'debuff']])}
      </div></button>`;
  }).join('');
  const hand = c.hand.map((card,i)=>cardHTML(card,{
    act:'card', i, hot:i+1, selected:c.selected===i,
    disabled: cardDef(card).cost>c.energy,
  })).join('') || '<p style="color:#aeb9e8;font-style:italic;padding-bottom:80px">Your hand is empty — end the turn.</p>';
  app.innerHTML = `<div class="screen">${topbar()}
    <div class="arena">
      <div class="hero"><div class="hero-art">🧙</div>
        <div class="nameplate"><h3>The Archivist</h3>
          <div class="hpbar"><i style="width:${Math.max(0,S.hp/S.maxHp*100)}%"></i></div>
          <div>❤ ${S.hp}/${S.maxHp}</div>
          ${badges([c.block&&[`🛡 ${c.block} Block`,'block'], c.strength&&[`✦ +${c.strength} Strength`,'buff'],
                    c.thorns&&[`🌹 ${c.thorns} Thorns`,'buff'], c.regen&&[`🦅 Regen ${c.regen}`,'buff'],
                    c.blockPerTurn&&[`🗼 +${c.blockPerTurn} Block/turn`,'buff'],
                    c.weakActive&&['💧 Weak — attacks -25%','debuff']])}
        </div></div>
      <div class="enemies">${enemies}</div>
    </div>
    <div class="logline">${esc(S.log)} <span style="color:#93a1d6">· Turn ${c.turn}</span></div>
    <div class="handbar">
      <div class="energy"><div><b>${c.energy}</b><br><span>ENERGY</span></div></div>
      <div class="pile"><div class="stack">${c.drawPile.length}</div>Draw pile</div>
      <div class="hand">${hand}</div>
      <div class="pile discard"><div class="stack">${c.discard.length}</div>Discard</div>
      <div class="endturn">
        <button class="btn" data-act="end">End turn (E) ⏭</button>
        <span style="color:#93a1d6;font-size:12.5px;text-align:center">Block fades at<br>your next turn</span>
      </div>
    </div></div>`;
}
function renderReward(){
  const r = S.reward;
  const title = r.kind==='treasure' ? '🎁 A hidden cache!' : r.kind==='elite' ? '💀 Elite defeated!' : '⚔ Victory!';
  app.innerHTML = `<div class="screen">${topbar()}<div class="panel-wrap"><div class="panel">
    <h2>${title}</h2>
    <p class="sub">${r.gold?`You gain <span class="price">🪙 ${r.gold} gold</span>. `:''}
    ${r.relic?`Relic claimed: <b>${RELICS[r.relic].art} ${esc(RELICS[r.relic].name)}</b> — ${esc(RELICS[r.relic].text)}`:''}
    ${r.offers.length?'Choose a card to add to your deck:':''}</p>
    <div class="choices">${r.offers.map((card,i)=>cardHTML(card,{act:'reward',i})).join('')}</div>
    <p style="margin-top:22px"><button class="btn ${r.offers.length?'ghost':''}" data-act="skip-reward">
      ${r.offers.length?'Skip — keep the deck lean':'Continue up the stair →'}</button></p>
  </div></div></div>`;
}
function renderRest(){
  const plain = S.deck.filter(c=>!c.upgraded).length;
  app.innerHTML = `<div class="screen">${topbar()}<div class="panel-wrap"><div class="panel">
    <div class="big-emoji">🔥</div><h2>A quiet landing</h2>
    <p class="sub">Embers, a kettle, and a moment to breathe before the next floor.</p>
    <div class="choices">
      <button class="choice-btn" data-act="rest-heal"><div class="ic">🛌</div><h3>Rest</h3>
        <p>Heal ${Math.round(S.maxHp*0.3)} HP (30% of max). You are at ${S.hp}/${S.maxHp}.</p></button>
      <button class="choice-btn" data-act="rest-upgrade" ${plain?'':'disabled'}><div class="ic">🔨</div><h3>Forge a card</h3>
        <p>Upgrade a random card in your deck (${plain} not yet upgraded). Upgraded cards hit harder forever.</p></button>
    </div></div></div></div>`;
}
function renderShop(){
  const sh = S.shop;
  const cards = sh.cards.map((item,i)=> item.sold
    ? `<div class="choice-btn" style="opacity:.4"><div class="ic">✓</div><h3>Sold</h3><p>${esc(cardDef(item.card).name)}</p></div>`
    : `<div>${cardHTML(item.card,{act:'buy-card',i,disabled:S.gold<item.price})}
       <p style="margin-top:8px" class="price">🪙 ${item.price}</p></div>`).join('');
  app.innerHTML = `<div class="screen">${topbar()}<div class="panel-wrap"><div class="panel">
    <h2>🛒 The Margin Merchant</h2>
    <p class="sub">"Pages for coin, coin for pages. You have <span class="price">🪙 ${S.gold}</span>."</p>
    <div class="choices">${cards}
      ${sh.relic?`<button class="choice-btn" data-act="buy-relic" ${sh.relic.sold||S.gold<sh.relic.price?'disabled':''}>
        <div class="ic">${RELICS[sh.relic.id].art}</div><h3>${esc(RELICS[sh.relic.id].name)}</h3>
        <p>${esc(RELICS[sh.relic.id].text)}</p><p class="price">🪙 ${sh.relic.price}${sh.relic.sold?' · sold':''}</p></button>`:''}
      <button class="choice-btn" data-act="buy-heal" ${S.gold<sh.healPrice||S.hp>=S.maxHp?'disabled':''}>
        <div class="ic">🧪</div><h3>Ember Tonic</h3><p>Heal 20 HP now.</p><p class="price">🪙 ${sh.healPrice}</p></button>
      <button class="choice-btn" data-act="buy-remove" ${S.gold<sh.removePrice||S.deck.length<=5?'disabled':''}>
        <div class="ic">✂</div><h3>Cut a page</h3><p>Remove a random basic card — a leaner deck draws its best cards more often.</p>
        <p class="price">🪙 ${sh.removePrice}</p></button>
    </div>
    <p style="margin-top:20px;color:#ffe9c9;font-style:italic">${esc(S.log)}</p>
    <p style="margin-top:10px"><button class="btn" data-act="leave">Leave the shop →</button></p>
  </div></div></div>`;
}
function renderEvent(){
  const ev = S.event;
  app.innerHTML = `<div class="screen">${topbar()}<div class="panel-wrap"><div class="panel">
    <div class="big-emoji">${ev.art}</div><h2>${esc(ev.title)}</h2>
    <p class="sub">${esc(ev.text)}</p>
    <div class="choices">${ev.choices.map((ch,i)=>`
      <button class="choice-btn" data-act="event" data-i="${i}"><h3>${esc(ch.label)}</h3><p>${esc(ch.sub)}</p></button>`).join('')}
    </div></div></div></div>`;
}
function renderEnd(won){
  const mins = Math.max(1, Math.round((Date.now()-S.started)/60000));
  app.innerHTML = `<div class="screen"><div class="title-wrap"><div class="title-card">
    <div class="big-emoji">${won?'🏆':'📕'}</div>
    <h1 style="font-size:64px">${won?'THE ARCHIVE<br><span class="fall">IS SAVED</span>':'YOUR STORY<br><span class="fall">ENDS HERE</span>'}</h1>
    <p class="tagline">${won
      ? 'THE LAST EDITOR stamps your manuscript APPROVED, and the fires go out floor by floor.'
      : `The tower keeps your pages. You fell on floor ${Math.min(9,S.floor)} of 9.`}</p>
    <div class="title-feats">
      <div class="feat"><h3>⚔ Foes defeated</h3><p>${S.kills}</p></div>
      <div class="feat"><h3>🃏 Final deck</h3><p>${S.deck.length} cards · ${S.relics.length} relics</p></div>
      <div class="feat"><h3>⏱ The climb</h3><p>${mins} min · ${S.turns} turns · seed ${S.seed}</p></div>
    </div>
    <button class="btn" data-act="start">↻ Climb again</button>
  </div></div></div>`;
}
function showDeck(){
  const overlay = document.createElement('div');
  overlay.className='overlay'; overlay.id='deck-overlay';
  const sorted=[...S.deck].sort((a,b)=>cardDef(a).name.localeCompare(cardDef(b).name));
  overlay.innerHTML=`<div class="panel"><h2>🃏 Your deck (${S.deck.length})</h2>
    <p class="sub">Relics: ${S.relics.length?S.relics.map(id=>`${RELICS[id].art} ${esc(RELICS[id].name)}`).join(' · '):'none yet'}</p>
    <div class="deckgrid">${sorted.map(c=>cardHTML(c)).join('')}</div>
    <p style="margin-top:18px"><button class="btn" data-act="close-deck">Close (Esc)</button></p></div>`;
  document.body.appendChild(overlay);
}
function showHow(){
  const overlay=document.createElement('div');
  overlay.className='overlay'; overlay.id='deck-overlay';
  overlay.innerHTML=`<div class="panel" style="text-align:left"><h2 style="text-align:center">How to play</h2>
    <p class="sub" style="text-align:center">Nine floors. One deck. No second chances.</p>
    <div style="line-height:1.75;font-size:16.5px;color:#e6dcff">
    <p>🗺 <b>Map:</b> click a glowing room. Battles pay gold and a card draft; elites also drop a relic;
    rests heal or upgrade; shops sell cards, relics, healing and card removal.</p>
    <p>⚔ <b>Combat:</b> you have <b>3 Energy</b> a turn and draw 5 cards. Click a card (or press 1–9);
    attacks on a single foe ask you to click the target when there are several.</p>
    <p>👁 <b>Intent:</b> the badge above each foe is its next move — ⚔ damage, 🛡 block, ✦ buff.
    Block absorbs damage but fades at the start of your next turn, so time your guards.</p>
    <p>✦ <b>Statuses:</b> Strength makes attacks hit harder. Vulnerable foes take 50% more damage.
    Weak foes deal 25% less. Powers stay for the whole fight; Exhaust cards leave until the next fight.</p>
    <p>🐉 <b>Goal:</b> reach floor 9 and defeat THE LAST EDITOR. Death ends the run — a lean, upgraded
    deck beats a fat one, so skipping a draft is often the winning play.</p></div>
    <p style="margin-top:18px;text-align:center"><button class="btn" data-act="close-deck">Close (Esc)</button></p></div>`;
  document.body.appendChild(overlay);
}

// ---------- input ----------
function backToMap(msg){
  S.screen='map'; S.reward=null; S.shop=null; S.event=null;
  if(msg) S.log=msg;
  if(S.hp<=0){ S.hp=0; S.screen='defeat'; sfx.lose(); }
  render();
}
document.addEventListener('click', ev=>{
  const el = ev.target.closest('[data-act]');
  if(!el || el.disabled) return;
  const act = el.dataset.act, i = Number(el.dataset.i);
  if(act==='start'){
    const seed = Number(params.get('seed')) || Math.floor(Math.random()*1e9);
    newRun(seed); beep(523,.12); render();
  }
  else if(act==='how') showHow();
  else if(act==='deck' && S) showDeck();
  else if(act==='close-deck') document.getElementById('deck-overlay')?.remove();
  else if(act==='node') enterNode(nodeById(el.dataset.id));
  else if(act==='card') playCard(i, null);
  else if(act==='target' && S.combat?.selected!=null) playCard(S.combat.selected, i);
  else if(act==='end') endTurn();
  else if(act==='reward'){
    const card=S.reward.offers[i]; S.deck.push(card); sfx.card();
    backToMap(`${cardDef(card).name} joins your deck (${S.deck.length} cards). Choose the next room.`);
  }
  else if(act==='skip-reward') backToMap('You climb on, deck unchanged. Choose the next room.');
  else if(act==='rest-heal'){
    const heal=Math.round(S.maxHp*0.3); S.hp=Math.min(S.maxHp,S.hp+heal); sfx.gold();
    backToMap(`You rest by the embers and heal ${heal} HP.`);
  }
  else if(act==='rest-upgrade'){
    const plain=S.deck.filter(c=>!c.upgraded);
    const c=pick(plain); c.upgraded=true; sfx.win();
    backToMap(`You forge ${cardDef(c).name} at the landing's little anvil.`);
  }
  else if(act==='buy-card'){
    const item=S.shop.cards[i];
    if(S.gold>=item.price && !item.sold){
      S.gold-=item.price; item.sold=true; S.deck.push(item.card); sfx.gold();
      S.log=`${cardDef(item.card).name} is yours.`;
    } render();
  }
  else if(act==='buy-relic'){
    const r=S.shop.relic;
    if(r && S.gold>=r.price && !r.sold){
      S.gold-=r.price; r.sold=true; S.relics.push(r.id); applyRelic(r.id); sfx.win();
      S.log=`${RELICS[r.id].name} claimed.`;
    } render();
  }
  else if(act==='buy-heal'){
    if(S.gold>=S.shop.healPrice){ S.gold-=S.shop.healPrice; S.hp=Math.min(S.maxHp,S.hp+20); sfx.gold(); S.log='Warmth spreads. +20 HP.'; }
    render();
  }
  else if(act==='buy-remove'){
    if(S.gold>=S.shop.removePrice){
      S.gold-=S.shop.removePrice;
      const basics=S.deck.filter(c=>['strike','guard'].includes(c.id));
      const pool=basics.length?basics:S.deck;
      const victim=pick(pool);
      S.deck.splice(S.deck.indexOf(victim),1);
      S.log=`${cardDef(victim).name} is cut from the deck.`;
    } render();
  }
  else if(act==='leave') backToMap('The merchant waves a page at you. Choose the next room.');
  else if(act==='event'){
    const msg=S.event.choices[i].fn(); sfx.card();
    backToMap(msg);
  }
});
document.addEventListener('keydown', ev=>{
  if(ev.key==='Escape'){ document.getElementById('deck-overlay')?.remove(); return; }
  if(document.getElementById('deck-overlay')) return;
  if(!S){ if(ev.key==='Enter') document.querySelector('[data-act="start"]')?.click(); return; }
  if(ev.key.toLowerCase()==='d'){ showDeck(); return; }
  if(S.screen==='combat'){
    if(ev.key.toLowerCase()==='e') endTurn();
    else if(/^[1-9]$/.test(ev.key)) playCard(Number(ev.key)-1, null);
  }
});

// ---------- boot / screenshot staging ----------
if(shot==='start'){ renderTitle(); }
else if(shot==='map'||shot==='combat'||shot==='reward'){
  newRun(Number(params.get('seed'))||7);
  // stage a mid-run look: some progress, a relic, a drafted card or two
  S.gold=118; S.hp=58; S.relics=['emberheart','brasskey'];
  S.deck.push(mkCard('twin'), mkCard('expose'));
  S.deck[0].upgraded=true;
  if(shot==='map'){
    S.map[0][1].done=true; S.at=S.map[0][1].id; S.floor=1;
    S.log='First room cleared. The stair branches — elite for a relic, or play it safe?';
    render();
  } else if(shot==='combat'){
    S.floor=3;
    startCombat('elite');
    S.combat.enemies[0].hp=Math.round(S.combat.enemies[0].maxHp*0.72);
    S.combat.block=6;
    S.log='The elite winds up a heavy blow — its intent says it all. Guard, or finish it first?';
    render();
  } else {
    S.floor=2; S.screen='reward'; S.gold+=64; S.reward={gold:64, relic:'thornpin',
      offers:[mkCard('barrage'),mkCard('might'),mkCard('comet')], kind:'elite'};
    S.relics.push('thornpin');
    render();
  }
  window.__shotReady=true;
}
else renderTitle();
