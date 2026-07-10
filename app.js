(() => {
  'use strict';
  const D = window.TRIP_DATA;
  const $ = (s, r=document) => r.querySelector(s);
  const $$ = (s, r=document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const norm = v => String(v ?? '').toLowerCase().replace(/\s+/g,'').replace(/[()（）·｜|/\\,，.。:：-]/g,'');
  const hasHangul = v => /[가-힣]/.test(String(v||''));
  const store = {
    get(k, fallback){ try { const v=localStorage.getItem('seoulstar_'+k); return v===null?fallback:JSON.parse(v); } catch { return fallback; } },
    set(k, v){ localStorage.setItem('seoulstar_'+k, JSON.stringify(v)); }
  };

  let favorites = new Set(store.get('favorites', []));
  let visited = new Set(store.get('visited', []));
  let placeNotes = store.get('placeNotes', {});
  let bought = new Set(store.get('bought', []));
  let shopNotes = store.get('shopNotes', {});
  let reminderDone = new Set(store.get('reminderDone', []));
  let currentView = 'home';
  let selectedDay = currentTripDay();
  let placeState = {q:'', day:'全部', category:'全部', favorites:false};
  let shopState = {q:'', category:'全部'};
  let guideGroup = '全部';
  let deferredPrompt = null;

  function currentTripDay(){
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    const start = new Date(D.meta.startDate+'T00:00:00+08:00');
    const idx = D.days.findIndex((_,i)=>{ const d=new Date(start); d.setDate(d.getDate()+i); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`===today; });
    return idx >= 0 ? D.days[idx].id : 'Day1';
  }

  function tripLabel(){
    const start = new Date(D.meta.startDate+'T00:00:00+08:00');
    const end = new Date(D.meta.endDate+'T23:59:59+08:00');
    const now = new Date();
    const days = Math.ceil((start-now)/86400000);
    if(now < start) return days <= 1 ? '明天出發 ✦' : `D-${days} 即將出發`;
    if(now <= end) return `旅行進行中 · ${currentTripDay()}`;
    return 'SEOUL MEMORY SAVED';
  }

  function smartNaverQuery(p){
    const addr = String(p.address||'').trim();
    const name = String(p.name||'').trim();
    if(hasHangul(addr)) return addr;
    if(hasHangul(name)) {
      const korean = name.match(/[가-힣0-9\s-]+/g)?.join(' ').replace(/\s+/g,' ').trim();
      if(korean && korean.length > 1) return korean;
    }
    const cleanName = name
      .replace(/住宿｜|仁川機場 T1｜BR\d+.*|東大門最後補貨區|明洞商圈/g,'')
      .split(/[｜|/]/)[0].trim();
    if(addr && !/韓國|Seoul$|서울$/.test(addr)) return addr;
    return cleanName || addr || name;
  }
  function smartNaverUrl(p){ return 'https://map.naver.com/p/search/'+encodeURIComponent(smartNaverQuery(p)); }
  function findPlace(id){ return D.places.find(p=>p.id===id); }
  function iconFor(p){
    const t=(p.category+' '+p.type).toLowerCase();
    if(t.includes('餐')) return '🍽'; if(t.includes('咖啡')||t.includes('甜點')) return '☕';
    if(t.includes('藥')) return '✚'; if(t.includes('購物')||t.includes('服飾')) return '♡';
    if(t.includes('交通')||t.includes('地鐵')||t.includes('機場')) return '✈'; if(t.includes('住宿')) return '⌂';
    if(t.includes('追星')) return '★'; return '✦';
  }
  function dayPlaces(day){ return D.places.filter(p => String(p.day||'').startsWith(day)); }
  function toast(msg){ const t=$('#toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(toast.t); toast.t=setTimeout(()=>t.classList.remove('show'),1900); }
  async function copyText(text){
    try { await navigator.clipboard.writeText(text); toast('已複製搜尋字'); }
    catch { const ta=document.createElement('textarea'); ta.value=text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('已複製搜尋字'); }
  }

  function switchView(view){
    currentView=view;
    $$('.view').forEach(x=>x.classList.toggle('active',x.id===`view-${view}`));
    $$('.nav-btn').forEach(x=>x.classList.toggle('active',x.dataset.view===view));
    window.scrollTo({top:0,behavior:'smooth'});
    renderCurrent();
  }
  function renderCurrent(){
    ({home:renderHome,itinerary:renderItinerary,shop:renderShop,places:renderPlaces,guide:renderGuide}[currentView]||renderHome)();
  }

  function flightCard(f){
    return `<article class="glass-card flight-card">
      <div class="flight-top"><div><div class="flight-badge">✦ ${esc(f.direction)} · ${esc(f.dateLabel)}</div><div class="flight-no">${esc(f.flight)}</div></div><small>${esc(f.airline)}</small></div>
      <div class="route-line">
        <div class="airport"><div class="time">${esc(f.depart)}</div><b>${esc(f.fromCode)} · ${esc(f.fromTerminal)}</b><small>${esc(f.fromCity)}</small></div>
        <div class="plane-line">✈</div>
        <div class="airport"><div class="time">${esc(f.arrive)}</div><b>${esc(f.toCode)} · ${esc(f.toTerminal)}</b><small>${esc(f.toCity)}</small></div>
      </div>
      <div class="flight-note"><b>${esc(f.transport)}</b><br>${esc(f.target)}</div>
      <div class="flight-actions"><button class="pill-btn" data-open-flight="${esc(f.id)}">完整提醒</button><a class="solid-btn" target="_blank" rel="noopener" href="${esc(D.flightLinks.eva)}">查即時航班</a></div>
    </article>`;
  }

  function renderHome(){
    const buyPct = Math.round((bought.size / D.shoppingItems.length) * 100) || 0;
    const remPct = Math.round((reminderDone.size / D.reminders.length) * 100) || 0;
    const favCount = favorites.size;
    $('#view-home').innerHTML = `
      <section class="hero">
        <div class="eyebrow">BLUE SILVER SEOUL DIARY</div>
        <h1>서울에서<br>반짝이는 5일</h1>
        <p>航班、每日路線、購物清單與重要提醒都放在這裡。餐廳維持候選制，當天再看排隊、天氣與胃口。</p>
        <div class="d-day"><i></i>${esc(tripLabel())}</div>
      </section>
      <div class="section-head"><div><h2>航班資訊</h2><p>目前表定時間，當天一定再確認</p></div><a class="text-btn" target="_blank" rel="noopener" href="${esc(D.flightLinks.eva)}">長榮動態 ↗</a></div>
      <div class="flight-grid">${D.flights.map(flightCard).join('')}</div>
      <div class="section-head"><div><h2>快速進入</h2><p>結帳或移動時不用慢慢找</p></div></div>
      <div class="quick-grid">
        <button class="glass-card quick-card blue" data-go="shop"><span class="icon">♡</span><b>要買什麼</b><small>${D.shoppingItems.length} 項商品清單，可勾選</small></button>
        <button class="glass-card quick-card" data-go="guide"><span class="icon">!</span><b>注意事項</b><small>入境、付款、退稅、醫美</small></button>
        <button class="glass-card quick-card" data-open-place="P002"><span class="icon">🚌</span><b>6001 巴士</b><small>住宿附近機場巴士站</small></button>
        <button class="glass-card quick-card" data-open-screens="1"><span class="icon">▧</span><b>原始截圖</b><small>${D.screenshots.length} 張索引資料庫</small></button>
      </div>
      <div class="section-head"><div><h2>準備進度</h2><p>資料只存在這台裝置</p></div></div>
      <article class="glass-card progress-card">
        <div class="progress-row"><span>購物清單</span><b>${bought.size}/${D.shoppingItems.length}</b></div><div class="progress-track"><div class="progress-fill" style="width:${buyPct}%"></div></div>
        <div class="stat-strip"><div class="stat"><b>${favCount}</b><small>收藏地點</small></div><div class="stat"><b>${reminderDone.size}</b><small>提醒完成</small></div><div class="stat"><b>${Math.round((buyPct+remPct)/2)}%</b><small>整體準備</small></div></div>
      </article>`;
    bindCommon($('#view-home'));
  }

  function renderItinerary(){
    const day = D.days.find(x=>x.id===selectedDay) || D.days[0];
    const ps = dayPlaces(selectedDay);
    $('#view-itinerary').innerHTML = `
      <div class="page-title"><div class="kicker">5 DAYS IN SEOUL</div><h1>每日行程</h1><p>主線先看清楚，餐廳與購物候選不要排死。</p></div>
      <div class="sticky-tools"><div class="chips">${D.days.map(d=>`<button class="chip ${d.id===selectedDay?'active':''}" data-day="${d.id}">${d.id.replace('Day','D')} · ${esc(d.date.split('（')[0])}</button>`).join('')}</div></div>
      <article class="glass-card day-card active-day">
        <div class="day-label"><span>${esc(day.id)} · ${esc(day.date)}</span><b>${ps.length} 個相關地點</b></div>
        <h2>${esc(day.route)}</h2>
        ${timeline('主行程',day.plan,'1')}${timeline('餐廳候選',day.food,'2')}${timeline('購物／備案',day.shopping,'3')}${timeline('今天要注意',day.reminder,'!')}
      </article>
      <div class="section-head"><div><h2>${esc(day.id)} 地點候選</h2><p>點 Naver 時優先使用韓文地址</p></div></div>
      <div class="place-list">${ps.length?ps.map(placeCard).join(''):'<div class="empty"><span>✦</span>這天沒有地點資料</div>'}</div>`;
    $$('[data-day]',$('#view-itinerary')).forEach(b=>b.onclick=()=>{selectedDay=b.dataset.day;renderItinerary();window.scrollTo({top:0,behavior:'smooth'});});
    bindCommon($('#view-itinerary'));
  }
  function timeline(label,text,icon){ return `<div class="timeline-block"><div class="timeline-icon">${icon}</div><div><strong>${esc(label)}</strong><p>${esc(text)}</p></div></div>`; }

  function placeCard(p){
    const fav=favorites.has(p.id);
    return `<article class="glass-card place-card">
      <div class="place-icon">${iconFor(p)}</div>
      <div class="place-main"><h3>${esc(p.name)}</h3><div class="place-meta">${esc([p.day,p.type,p.station].filter(Boolean).join(' · '))}</div><div class="place-hint">${esc(p.hint||p.address||'')}</div></div>
      <button class="fav-btn ${fav?'active':''}" data-fav="${esc(p.id)}" aria-label="收藏">${fav?'♥':'♡'}</button>
      <div class="place-actions"><button class="mini-btn" data-open-place="${esc(p.id)}">詳細</button><a class="mini-btn naver" target="_blank" rel="noopener" href="${esc(smartNaverUrl(p))}">Naver</a><button class="mini-btn copy" data-copy-place="${esc(p.id)}">複製搜尋字</button>${p.google?`<a class="mini-btn google" target="_blank" rel="noopener" href="${esc(p.google)}">Google</a>`:''}</div>
    </article>`;
  }

  function renderShop(){
    const cats=['全部',...new Set(D.shoppingItems.map(x=>x.category))];
    const q=norm(shopState.q);
    const items=D.shoppingItems.filter(x=>(shopState.category==='全部'||x.category===shopState.category)&&(!q||norm(x.name+' '+x.buyAt.join(' ')+' '+x.note).includes(q)));
    const pct=Math.round((bought.size/D.shoppingItems.length)*100)||0;
    $('#view-shop').innerHTML=`
      <div class="page-title"><div class="kicker">SHOPPING CHECKLIST</div><h1>清楚購物清單</h1><p>直接看「買什麼、去哪買、要注意什麼」，買到就勾起來。</p></div>
      <article class="glass-card shop-summary"><div class="progress-row"><span>已買到</span><b>${bought.size} / ${D.shoppingItems.length}</b></div><div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div><small>同功能產品先比較，不用每一款都囤。</small></article>
      <div class="sticky-tools"><div class="search-row"><label class="search-box">⌕<input id="shopSearch" value="${esc(shopState.q)}" placeholder="搜尋商品、店家或類型"></label><button class="filter-btn" id="shopRoutesBtn">路線</button></div><div class="chips">${cats.map(c=>`<button class="chip ${c===shopState.category?'active':''}" data-shop-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
      <div id="shopItems">${items.length?items.map(shopCard).join(''):'<div class="empty"><span>♡</span>沒有符合的商品</div>'}</div>
      <div class="section-head"><div><h2>購物路線</h2><p>避免為一個商品跨區</p></div></div>
      ${D.shoppingRoutes.map(r=>`<article class="glass-card route-card"><span class="day-tag">${esc(r.day)}</span><b>${esc(r.title)}</b><p>${esc(r.desc)}</p><div class="action-row">${r.placeIds.slice(0,5).map(id=>{const p=findPlace(id);return p?`<button class="mini-btn" data-open-place="${id}">${esc(p.name.split('/')[0])}</button>`:''}).join('')}</div></article>`).join('')}`;
    $('#shopSearch').oninput=e=>{const pos=e.target.selectionStart;shopState.q=e.target.value;clearTimeout(renderShop.t);renderShop.t=setTimeout(()=>{renderShop();const q=$('#shopSearch');q?.focus();q?.setSelectionRange(pos,pos);},140)};
    $$('[data-shop-cat]',$('#view-shop')).forEach(b=>b.onclick=()=>{shopState.category=b.dataset.shopCat;renderShop();});
    $('#shopRoutesBtn').onclick=()=>document.querySelector('.route-card')?.scrollIntoView({behavior:'smooth',block:'center'});
    $$('[data-shop-check]',$('#view-shop')).forEach(b=>b.onclick=()=>toggleBought(b.dataset.shopCheck));
    bindCommon($('#view-shop'));
  }
  function shopCard(x){
    const done=bought.has(x.id);
    return `<article class="glass-card shop-item ${done?'checked':''}">
      <button class="check-btn ${done?'checked':''}" data-shop-check="${x.id}">${done?'✓':''}</button>
      <div><div class="shop-top"><h3>${esc(x.name)}</h3><span class="priority ${esc(x.priority)}">${esc(x.priority)}</span></div><div class="shop-why">${esc(x.why)}</div><div class="buy-at">${x.buyAt.map(v=>`<span>${esc(v)}</span>`).join('')}</div><div class="shop-note">✦ ${esc(x.note)}</div><div class="action-row"><button class="mini-btn" data-open-shop="${x.id}">筆記／店家</button>${x.screen?`<button class="mini-btn" data-open-screen="${x.screen}">看原截圖</button>`:''}</div></div>
    </article>`;
  }
  function toggleBought(id){ bought.has(id)?bought.delete(id):bought.add(id); store.set('bought',[...bought]); renderShop(); toast(bought.has(id)?'已標記買到':'已取消勾選'); }

  function renderPlaces(){
    const days=['全部','交通/住宿',...D.days.map(x=>x.id)];
    const cats=['全部',...new Set(D.places.map(p=>p.category).filter(Boolean))];
    const q=norm(placeState.q);
    const ps=D.places.filter(p=>{
      const dm=placeState.day==='全部'||(placeState.day==='交通/住宿'?p.day==='交通/住宿':String(p.day).startsWith(placeState.day));
      const cm=placeState.category==='全部'||p.category===placeState.category;
      const fm=!placeState.favorites||favorites.has(p.id);
      const qm=!q||norm([p.name,p.address,p.hint,p.station,p.type].join(' ')).includes(q);
      return dm&&cm&&fm&&qm;
    });
    $('#view-places').innerHTML=`
      <div class="page-title"><div class="kicker">NAVER READY PLACES</div><h1>地點資料庫</h1><p>Naver 改成優先搜尋韓文店名／地址；仍找不到可複製搜尋字。</p></div>
      <div class="sticky-tools"><div class="search-row"><label class="search-box">⌕<input id="placeSearch" value="${esc(placeState.q)}" placeholder="搜尋店名、區域、餐點"></label><button class="filter-btn ${placeState.favorites?'active':''}" id="favOnly">${placeState.favorites?'♥':'♡'}</button></div>
      <div class="chips">${days.map(d=>`<button class="chip ${d===placeState.day?'active':''}" data-place-day="${esc(d)}">${esc(d)}</button>`).join('')}</div>
      <div class="chips">${cats.map(c=>`<button class="chip ${c===placeState.category?'active':''}" data-place-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
      <div class="warning-banner"><b>Naver 搜不到怎麼辦：</b>點「複製搜尋字」貼進 Naver Map；新版不再把中文、英文與地址全部塞在一起。</div>
      <div class="section-head"><div><h2>${ps.length} 個地點</h2><p>餐廳維持候選，不代表一定要去</p></div></div>
      <div class="place-list">${ps.length?ps.map(placeCard).join(''):'<div class="empty"><span>⌖</span>找不到符合地點</div>'}</div>`;
    $('#placeSearch').oninput=e=>{const pos=e.target.selectionStart;placeState.q=e.target.value;clearTimeout(renderPlaces.t);renderPlaces.t=setTimeout(()=>{renderPlaces();const q=$('#placeSearch');q?.focus();q?.setSelectionRange(pos,pos);},150)};
    $('#favOnly').onclick=()=>{placeState.favorites=!placeState.favorites;renderPlaces();};
    $$('[data-place-day]',$('#view-places')).forEach(b=>b.onclick=()=>{placeState.day=b.dataset.placeDay;renderPlaces();});
    $$('[data-place-cat]',$('#view-places')).forEach(b=>b.onclick=()=>{placeState.category=b.dataset.placeCat;renderPlaces();});
    bindCommon($('#view-places'));
  }

  function renderGuide(){
    const groups=['全部',...new Set(D.reminders.map(r=>r.group))];
    const items=D.reminders.filter(r=>guideGroup==='全部'||r.group===guideGroup);
    $('#view-guide').innerHTML=`
      <div class="page-title"><div class="kicker">DON'T FORGET</div><h1>旅行注意事項</h1><p>這裡只放真的需要提醒的事，不再放同行清單。</p></div>
      <article class="glass-card guide-hero"><h2>最重要：兩趟都是仁川 T1</h2><p><strong>去程 BR170：</strong>ICN T1 抵達後搭 6001。<br><strong>回程 BR159：</strong>ICN T1 出發，不要跑到 T2；目標 16:30 前到機場。</p></article>
      <div class="sticky-tools"><div class="chips">${groups.map(g=>`<button class="chip ${g===guideGroup?'active':''}" data-guide-group="${esc(g)}">${esc(g)}</button>`).join('')}</div></div>
      <div>${items.map(reminderCard).join('')}</div>
      <article class="glass-card route-card"><span class="day-tag">資料庫</span><b>需要核對原始截圖？</b><p>243 張 Excel 內嵌截圖仍完整保留，但不會再混在攻略提醒裡。</p><div class="action-row"><button class="solid-btn" data-open-screens="1">開啟截圖索引</button></div></article>`;
    $$('[data-guide-group]',$('#view-guide')).forEach(b=>b.onclick=()=>{guideGroup=b.dataset.guideGroup;renderGuide();});
    $$('[data-reminder]',$('#view-guide')).forEach(b=>b.onclick=()=>toggleReminder(b.dataset.reminder));
    bindCommon($('#view-guide'));
  }
  function reminderCard(r){
    const done=reminderDone.has(r.id);
    return `<article class="glass-card reminder-card ${done?'done':''}"><button class="check-btn ${done?'checked':''}" data-reminder="${r.id}">${done?'✓':''}</button><div><h3>${esc(r.title)}</h3><p>${esc(r.content)}</p><div class="reminder-foot"><span>${esc(r.group)} · ${esc(r.source)}</span><span class="importance ${esc(r.importance)}">${esc(r.importance)}</span></div></div></article>`;
  }
  function toggleReminder(id){ reminderDone.has(id)?reminderDone.delete(id):reminderDone.add(id); store.set('reminderDone',[...reminderDone]); renderGuide(); }

  function bindCommon(root){
    $$('[data-go]',root).forEach(b=>b.onclick=()=>switchView(b.dataset.go));
    $$('[data-open-place]',root).forEach(b=>b.onclick=()=>openPlace(b.dataset.openPlace));
    $$('[data-open-flight]',root).forEach(b=>b.onclick=()=>openFlight(b.dataset.openFlight));
    $$('[data-open-shop]',root).forEach(b=>b.onclick=()=>openShop(b.dataset.openShop));
    $$('[data-open-screen]',root).forEach(b=>b.onclick=()=>openScreen(b.dataset.openScreen));
    $$('[data-open-screens]',root).forEach(b=>b.onclick=()=>openScreens());
    $$('[data-copy-place]',root).forEach(b=>b.onclick=()=>{const p=findPlace(b.dataset.copyPlace);if(p)copyText(smartNaverQuery(p));});
    $$('[data-fav]',root).forEach(b=>b.onclick=()=>toggleFavorite(b.dataset.fav));
  }
  function toggleFavorite(id){ favorites.has(id)?favorites.delete(id):favorites.add(id); store.set('favorites',[...favorites]); renderCurrent(); toast(favorites.has(id)?'已收藏':'已取消收藏'); }

  function openModal(html){ $('#modalContent').innerHTML=html; $('#modal').classList.add('open'); $('#modal').setAttribute('aria-hidden','false'); document.body.style.overflow='hidden'; }
  function closeModal(){ $('#modal').classList.remove('open'); $('#modal').setAttribute('aria-hidden','true'); document.body.style.overflow=''; }

  function openFlight(id){
    const f=D.flights.find(x=>x.id===id); if(!f)return;
    openModal(`<div class="modal-meta">${esc(f.direction)} · ${esc(f.dateLabel)} · ${esc(f.flight)}</div><h2>${esc(f.fromCode)} ${esc(f.depart)} → ${esc(f.toCode)} ${esc(f.arrive)}</h2>
      <div class="detail-block"><strong>航廈</strong>${esc(f.fromCity)} ${esc(f.fromTerminal)} → ${esc(f.toCity)} ${esc(f.toTerminal)}</div>
      <div class="detail-block"><strong>機場交通</strong>${esc(f.transport)}</div>
      <div class="detail-block"><strong>時間目標</strong>${esc(f.target)}</div>
      <div class="detail-block"><strong>一定要再確認</strong>${esc(f.warning)}</div>
      <div class="action-row"><a class="solid-btn" target="_blank" rel="noopener" href="${esc(D.flightLinks.eva)}">長榮航班動態</a><a class="outline-btn" target="_blank" rel="noopener" href="${esc(id==='F_OUT'?D.flightLinks.taoyuan:D.flightLinks.incheon)}">機場班表</a></div>`);
  }

  function openPlace(id){
    const p=findPlace(id); if(!p)return;
    const query=smartNaverQuery(p);
    const related=relatedScreens(p).slice(0,6);
    openModal(`<div class="modal-meta">${esc([p.day,p.category,p.type].filter(Boolean).join(' · '))}</div><h2>${iconFor(p)} ${esc(p.name)}</h2>
      <div class="action-row"><a class="solid-btn" target="_blank" rel="noopener" href="${esc(smartNaverUrl(p))}">開啟 Naver Map</a>${p.google?`<a class="outline-btn" target="_blank" rel="noopener" href="${esc(p.google)}">Google Maps</a>`:''}</div>
      <div class="detail-block"><strong>Naver 建議搜尋字</strong><div class="naver-query">${esc(query)}</div><button class="mini-btn copy" id="copyQuery" style="margin-top:8px">複製搜尋字</button></div>
      <div class="detail-block"><strong>地址</strong>${esc(p.address||'未填')}</div>
      <div class="detail-block"><strong>最近地鐵站</strong>${esc(p.station||'未填')}</div>
      <div class="detail-block"><strong>行程重點</strong>${esc(p.hint||'—')}</div>
      <div class="detail-block"><strong>我的筆記</strong><textarea id="placeNote" placeholder="必點餐點、集合時間、想買的東西…">${esc(placeNotes[p.id]||'')}</textarea><button class="solid-btn" id="savePlaceNote" style="margin-top:9px">儲存筆記</button></div>
      ${related.length?`<div class="detail-block"><strong>可能相關截圖</strong><div class="screenshot-grid">${related.map(screenCard).join('')}</div></div>`:''}`);
    $('#copyQuery').onclick=()=>copyText(query);
    $('#savePlaceNote').onclick=()=>{placeNotes[p.id]=$('#placeNote').value.trim();store.set('placeNotes',placeNotes);toast('筆記已儲存');};
    $$('[data-open-screen]',$('#modalContent')).forEach(b=>b.onclick=()=>openScreen(b.dataset.openScreen));
  }

  function relatedScreens(p){
    const tokens=(p.name+' '+p.address).split(/[\/·｜()（）]/).map(norm).filter(x=>x.length>=2).sort((a,b)=>b.length-a.length);
    return D.screenshots.filter(s=>tokens.some(t=>norm(s.content+' '+s.file).includes(t)));
  }

  function openShop(id){
    const x=D.shoppingItems.find(v=>v.id===id); if(!x)return;
    const ps=x.placeIds.map(findPlace).filter(Boolean);
    openModal(`<div class="modal-meta">${esc(x.category)} · ${esc(x.priority)}</div><h2>${esc(x.name)}</h2>
      <div class="detail-block"><strong>為什麼放進清單</strong>${esc(x.why)}</div>
      <div class="detail-block"><strong>購買提醒</strong>${esc(x.note)}</div>
      <div class="detail-block"><strong>可找地點</strong><div class="action-row">${ps.map(p=>`<button class="mini-btn" data-open-place="${p.id}">${esc(p.name)}</button>`).join('')}</div></div>
      <div class="detail-block"><strong>我的商品筆記</strong><textarea id="shopNote" placeholder="色號、數量、預算、幫誰買…">${esc(shopNotes[x.id]||'')}</textarea><button class="solid-btn" id="saveShopNote" style="margin-top:9px">儲存筆記</button></div>
      ${x.screen?`<button class="outline-btn" data-open-screen="${x.screen}">查看原始截圖 ${esc(x.screen)}</button>`:''}`);
    $('#saveShopNote').onclick=()=>{shopNotes[x.id]=$('#shopNote').value.trim();store.set('shopNotes',shopNotes);toast('商品筆記已儲存');};
    bindCommon($('#modalContent'));
  }

  function screenCard(x){ return `<button class="screen-card" data-open-screen="${esc(x.id)}">${x.image?`<img src="${esc(x.image)}" loading="lazy" alt="${esc(x.id)}">`:''}<div><b>${esc(x.id)} · ${esc(x.category)}</b><small>${esc(x.content)}</small></div></button>`; }
  function openScreen(id){
    const x=D.screenshots.find(s=>s.id===id); if(!x)return;
    openModal(`<div class="modal-meta">${esc(x.id)} · ${esc(x.category)}</div><h2>${esc(x.content)}</h2>${x.image?`<img class="screenshot-large" src="${esc(x.image)}" alt="${esc(x.id)}">`:''}<div class="detail-block"><strong>原始檔名</strong>${esc(x.file)}</div>${x.duplicate?`<div class="detail-block"><strong>重複提醒</strong>${esc(x.duplicate)}</div>`:''}`);
  }
  function openScreens(){
    openModal(`<div class="modal-meta">SCREENSHOT DATABASE</div><h2>原始截圖索引</h2><div class="search-box" style="margin:13px 0">⌕<input id="screenSearch" placeholder="搜尋商品、店名或內容"></div><div class="screenshot-grid" id="screenGrid"></div><button class="outline-btn" id="moreScreens" style="width:100%;margin-top:12px">載入更多</button>`);
    let limit=40;
    const update=()=>{const q=norm($('#screenSearch').value);const list=D.screenshots.filter(s=>!q||norm(s.content+' '+s.category+' '+s.file).includes(q));$('#screenGrid').innerHTML=list.slice(0,limit).map(screenCard).join('');$('#moreScreens').classList.toggle('hidden',limit>=list.length);$$('[data-open-screen]',$('#screenGrid')).forEach(b=>b.onclick=()=>openScreen(b.dataset.openScreen));};
    $('#screenSearch').oninput=update;$('#moreScreens').onclick=()=>{limit+=40;update();};update();
  }

  function openSettings(){
    openModal(`<div class="modal-meta">SEOUL STAR LOG v${esc(D.meta.version)}</div><h2>更多功能</h2><div class="settings-grid">
      <button class="settings-btn" id="installBtn">加入手機主畫面<small>PWA 版本需放在 HTTPS 網址才能完整安裝</small></button>
      <button class="settings-btn" data-open-screens="1">原始截圖資料庫<small>${D.screenshots.length} 張 Excel 內嵌縮圖</small></button>
      <button class="settings-btn" id="exportBtn">匯出個人進度<small>收藏、購物勾選、提醒完成與筆記</small></button>
      <button class="settings-btn" id="importBtn">匯入個人進度<small>讀取先前匯出的 JSON</small></button>
      <button class="settings-btn" id="clearBtn">清除個人資料<small>不會刪除行程與地點資料</small></button>
    </div><input type="file" id="importFile" accept="application/json" hidden>`);
    bindCommon($('#modalContent'));
    $('#installBtn').onclick=installApp;
    $('#exportBtn').onclick=exportProgress;
    $('#importBtn').onclick=()=>$('#importFile').click();
    $('#importFile').onchange=importProgress;
    $('#clearBtn').onclick=clearProgress;
  }
  function exportProgress(){
    const payload={favorites:[...favorites],visited:[...visited],placeNotes,bought:[...bought],shopNotes,reminderDone:[...reminderDone]};
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));a.download='seoul-star-progress.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500);
  }
  async function importProgress(e){
    try{const j=JSON.parse(await e.target.files[0].text());favorites=new Set(j.favorites||[]);visited=new Set(j.visited||[]);placeNotes=j.placeNotes||{};bought=new Set(j.bought||[]);shopNotes=j.shopNotes||{};reminderDone=new Set(j.reminderDone||[]);store.set('favorites',[...favorites]);store.set('visited',[...visited]);store.set('placeNotes',placeNotes);store.set('bought',[...bought]);store.set('shopNotes',shopNotes);store.set('reminderDone',[...reminderDone]);closeModal();renderCurrent();toast('進度已匯入');}catch{toast('匯入失敗，請確認檔案');}
  }
  function clearProgress(){
    if(!confirm('確定清除收藏、購物勾選、提醒完成與所有筆記嗎？'))return;
    favorites=new Set();visited=new Set();placeNotes={};bought=new Set();shopNotes={};reminderDone=new Set();
    ['favorites','visited','placeNotes','bought','shopNotes','reminderDone'].forEach(k=>localStorage.removeItem('seoulstar_'+k));closeModal();renderCurrent();toast('個人進度已清除');
  }
  async function installApp(){ if(deferredPrompt){deferredPrompt.prompt();await deferredPrompt.userChoice;deferredPrompt=null;}else toast('請用瀏覽器選單「加入主畫面」'); }

  $$('.nav-btn').forEach(b=>b.onclick=()=>switchView(b.dataset.view));
  $$('[data-go="home"]').forEach(b=>b.onclick=()=>switchView('home'));
  $('#moreBtn').onclick=openSettings;
  $('#modalClose').onclick=closeModal;
  $('#modal').onclick=e=>{if(e.target===$('#modal'))closeModal();};
  addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});
  addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredPrompt=e;});
  if('serviceWorker' in navigator && location.protocol!=='file:') navigator.serviceWorker.register('service-worker.js').catch(()=>{});
  renderHome();
})();
