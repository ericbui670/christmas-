/* Christmas Together — GitHub Pages prototype
   Demo data is stored in this browser only. Do not use this prototype for real
   private accounts, payments, secret draws or sensitive family information. */
(() => {
  "use strict";
  const STORAGE_KEY = "christmasTogetherDemo_v1";
  const YEAR = new Date().getFullYear();
  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => [...root.querySelectorAll(selector)];
  const uid = () => Math.random().toString(36).slice(2,10);
  const initials = name => (name || "?").trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = n => new Intl.NumberFormat("en-AU",{style:"currency",currency:"AUD",maximumFractionDigits:0}).format(Number(n)||0);
  const dateText = value => value ? new Date(value+"T00:00:00").toLocaleDateString("en-AU",{day:"numeric",month:"short",year:"numeric"}) : "Not set";

  const freshState = () => ({
    setupComplete:false, currentUserId:null, family:null, members:[], year: YEAR,
    event:{date:`${YEAR}-12-25`,location:"To be confirmed",drawDate:`${YEAR}-08-01`,status:"planning",schedule:[],food:[],announcements:[],attendance:{},activities:[]},
    budget:{total:1500,expenses:[]}, kk:{enabled:false,participants:[],assignments:[],budget:50,drawn:false,wishlists:{}},
    approvals:[], audit:[], settings:{memberPosts:"instant",currency:"AUD"}
  });
  let state = loadState();
  let currentPage = "dashboard";

  function loadState(){
    try { const saved=localStorage.getItem(STORAGE_KEY); return saved ? {...freshState(),...JSON.parse(saved)} : freshState(); }
    catch(e){ return freshState(); }
  }
  function save(){
    localStorage.setItem(STORAGE_KEY,JSON.stringify(state));
    updateIdentity();
  }
  function currentUser(){ return state.members.find(m=>m.id===state.currentUserId) || null; }
  function isHost(){ return currentUser()?.role==="Funding Host"; }
  function canOrganise(){ return ["Funding Host","Event Organiser","Assistant Organiser"].includes(currentUser()?.role); }
  function log(action,details=""){
    state.audit.unshift({id:uid(),action,details,by:currentUser()?.name||"System",at:new Date().toISOString()});
    state.audit=state.audit.slice(0,150);
  }
  function updateIdentity(){
    const user=currentUser(), family=state.family;
    $("#familyNameSide").textContent=family?.name||"No family yet";
    $("#roleSide").textContent=user?.role||"Not signed in";
    $("#userNameSide").textContent=user?.name||"Guest";
    $("#userRoleSide").textContent=user?.role||"Guest";
    $("#userAvatar").textContent=initials(user?.name||"G");
    $("#userAvatarTop").textContent=initials(user?.name||"G");
    $("#userNameTop").textContent=user?.name||"Guest";
    $("#yearPill").textContent=`Christmas ${state.year||YEAR}`;
  }
  function toast(message,error=false){
    const el=document.createElement("div");el.className="toast"+(error?" error":"");el.textContent=message;
    $("#toastRegion").append(el);setTimeout(()=>el.remove(),3200);
  }
  function auditList(){ return state.audit.slice(0,6).map(a=>`<div class="list-row"><div class="list-icon">↻</div><div class="list-copy"><strong>${escapeHtml(a.action)}</strong><small>${escapeHtml(a.by)} · ${new Date(a.at).toLocaleString("en-AU",{dateStyle:"medium",timeStyle:"short"})}</small></div></div>`).join("") || `<div class="empty-state">No activity recorded yet.</div>`; }
  function pageHeading(kicker,title,desc,actions=""){return `<div class="page-heading"><div><p class="eyebrow">${kicker}</p><h1>${title}</h1><p>${desc}</p></div><div class="heading-actions">${actions}</div></div>`;}
  function card(title,body,action=""){return `<section class="card"><div class="card-head"><h3>${title}</h3>${action}</div>${body}</section>`;}
  function avatar(name){return `<span class="role-avatar">${escapeHtml(initials(name))}</span>`;}
  function roleTag(role){return `<span class="role-tag">${escapeHtml(role)}</span>`;}
  function empty(title,desc){return `<div class="empty-state"><strong>${title}</strong>${desc}</div>`;}
  function membersByRole(role){return state.members.filter(m=>m.role===role);}
  function eventOrganiser(){return membersByRole("Event Organiser")[0];}
  function assistant(){return membersByRole("Assistant Organiser")[0];}
  function countdown(target){
    const diff=Math.max(0,new Date(target+"T00:00:00").getTime()-Date.now());
    const days=Math.floor(diff/86400000),hours=Math.floor(diff%86400000/3600000);
    const mins=Math.floor(diff%3600000/60000),secs=Math.floor(diff%60000/1000);
    return `<div class="countdown"><div class="countdown-unit"><strong>${days}</strong><small>Days</small></div><div class="countdown-unit"><strong>${hours}</strong><small>Hours</small></div><div class="countdown-unit"><strong>${mins}</strong><small>Mins</small></div><div class="countdown-unit"><strong>${secs}</strong><small>Secs</small></div></div>`;
  }
  function renderDashboard(){
    const people=state.members.length, yes=Object.values(state.event.attendance||{}).filter(x=>x==="Yes").length;
    const spent=state.budget.expenses.reduce((s,x)=>s+Number(x.amount),0), remaining=Number(state.budget.total)-spent;
    const organiser=eventOrganiser(), assist=assistant();
    const hero=state.event.status==="drawn"
      ? `<p class="eyebrow">YOUR FAMILY CHRISTMAS ${state.year}</p><h2>The Christmas crew is ready.</h2><p>${escapeHtml(state.event.location||"Location to be confirmed")} · ${dateText(state.event.date)}. Your event team is selected and planning can begin.</p><button class="btn" data-go="planning">Open event planner →</button>`
      : `<p class="eyebrow">A LITTLE SOMETHING TO LOOK FORWARD TO</p><h2>Christmas is coming together.</h2><p>Your family workspace is ready. Keep track of the draw, plans, contributions and everything happening before the big day.</p><button class="btn" data-go="annual">View this Christmas →</button>${countdown(state.event.drawDate||`${state.year}-08-01`)}`;
    $("#pageContent").innerHTML=pageHeading("FAMILY WORKSPACE","Good things are in the making.","Your shared place to plan, organise and remember Christmas.",`<button class="btn btn-secondary" data-action="quick-post">＋ Share an update</button>`)
    +`<div class="grid grid-4">
      <div class="card stat-card"><div class="stat-icon">♙</div><div><div class="stat-label">Family members</div><div class="stat-value">${people}</div><div class="stat-foot">In this workspace</div></div></div>
      <div class="card stat-card"><div class="stat-icon amber">✓</div><div><div class="stat-label">Attending</div><div class="stat-value">${yes}</div><div class="stat-foot">Confirmed yes</div></div></div>
      <div class="card stat-card"><div class="stat-icon blue">☷</div><div><div class="stat-label">Planned activities</div><div class="stat-value">${state.event.activities.length+state.event.schedule.length}</div><div class="stat-foot">Schedule and activities</div></div></div>
      <div class="card stat-card"><div class="stat-icon pink">＄</div><div><div class="stat-label">Budget remaining</div><div class="stat-value">${money(remaining)}</div><div class="stat-foot">Of ${money(state.budget.total)}</div></div></div>
    </div>
    <div class="grid grid-2 section-gap">
      <section class="card hero-card">${hero}</section>
      ${card("The people making it happen",`<div class="role-row">${avatar(state.family?.hostName||"Host")}<div class="role-info"><strong>${escapeHtml(state.family?.hostName||"Funding Host")}</strong><small>Primary family owner</small></div>${roleTag("Funding Host")}</div>
      <div class="role-row">${avatar(organiser?.name||"Not selected")}<div class="role-info"><strong>${escapeHtml(organiser?.name||"Not selected")}</strong><small>Annual event organiser</small></div>${roleTag("Organiser")}</div>
      <div class="role-row">${avatar(assist?.name||"Not selected")}<div class="role-info"><strong>${escapeHtml(assist?.name||"Not selected")}</strong><small>Helps coordinate the event</small></div>${roleTag("Assistant")}</div>`,`<button class="subtle-link" data-go="people">View family →</button>`)}
    </div>
    <div class="grid grid-2 section-gap">
      ${card("Coming up",state.event.schedule.length?state.event.schedule.slice(0,4).map(s=>`<div class="list-row"><div class="list-icon">◷</div><div class="list-copy"><strong>${escapeHtml(s.title)}</strong><small>${dateText(s.date)} · ${escapeHtml(s.time||"Time TBC")}</small></div></div>`).join(""):empty("No schedule items yet","Add the first activity or event time."),`<button class="subtle-link" data-go="planning">Open schedule →</button>`)}
      ${card("Recent family updates",state.event.announcements.length?state.event.announcements.slice(0,4).map(a=>`<div class="list-row"><div class="list-icon">◉</div><div class="list-copy"><strong>${escapeHtml(a.title)}</strong><small>${escapeHtml(a.author)} · ${dateText(a.date)}</small></div></div>`).join(""):empty("It's quiet for now","Share a question, update or bit of news."),`<button class="subtle-link" data-go="announcements">View all →</button>`)}
    </div>
    <div class="section-gap">${card("Recent activity",auditList())}</div>`;
  }
  function renderAnnual(){
    const host=state.family?.hostName||"Not set";
    $("#pageContent").innerHTML=pageHeading("ANNUAL EVENT",`Christmas ${state.year}`,"All the important details for this year's family celebration.",`<button class="btn btn-primary" data-action="edit-event">Edit event details</button>`)
    +`<div class="grid grid-3">
      <div class="card"><p class="eyebrow">EVENT DATE</p><h2>${dateText(state.event.date)}</h2><p class="muted-text">The planned family celebration</p></div>
      <div class="card"><p class="eyebrow">LOCATION</p><h2>${escapeHtml(state.event.location||"To be confirmed")}</h2><p class="muted-text">Event location</p></div>
      <div class="card"><p class="eyebrow">DRAW DATE</p><h2>${dateText(state.event.drawDate)}</h2><p class="muted-text">Organiser selection date</p></div>
    </div>
    <div class="grid grid-2 section-gap">
      ${card("Annual roles",`<div class="role-row">${avatar(host)}<div class="role-info"><strong>${escapeHtml(host)}</strong><small>Permanent family authority</small></div>${roleTag("Funding Host")}</div>
      <div class="role-row">${avatar(eventOrganiser()?.name||"Unselected")}<div class="role-info"><strong>${escapeHtml(eventOrganiser()?.name||"Not selected")}</strong><small>Selected for ${state.year}</small></div>${roleTag("Organiser")}</div>
      <div class="role-row">${avatar(assistant()?.name||"Unselected")}<div class="role-info"><strong>${escapeHtml(assistant()?.name||"Not selected")}</strong><small>Selected for ${state.year}</small></div>${roleTag("Assistant")}</div>`)}
      ${card("Draw status",`<div class="notice ${state.event.status==="drawn"?"":"warning"}"><strong>${state.event.status==="drawn"?"Draw completed":"Draw not completed"}</strong><span>${state.event.status==="drawn"?"The annual roles have been assigned.":"The Funding Host can review eligibility and run the demo draw."}</span></div><div class="section-gap"><p class="muted-text">The demo draw uses the members currently in this browser. Real draws must be generated and validated on a secure backend.</p></div>${isHost()?`<button class="btn btn-primary" data-action="draw-roles">${state.event.status==="drawn"?"Run a new demo draw":"Review and run draw"}</button>`:""}`)}
    </div>
    ${card("Yearly history",`<div class="notice">Each Christmas should be stored as a separate annual record. This prototype currently keeps one active demo year; historical archive support will be added with the backend.</div>`)}`;
  }
  function renderPeople(){
    const rows=state.members.map(m=>`<tr><td><div class="member-line">${avatar(m.name)}<strong>${escapeHtml(m.name)}</strong></div></td><td>${escapeHtml(m.email||"—")}</td><td>${roleTag(m.role)}</td><td><span class="status">${m.status||"Active"}</span></td><td>${isHost()?`<button class="subtle-link" data-action="member-menu" data-id="${m.id}">Manage</button>`:"—"}</td></tr>`).join("");
    $("#pageContent").innerHTML=pageHeading("YOUR FAMILY","Family members","See who's part of the workspace and the role they currently hold.",isHost()?`<button class="btn btn-primary" data-action="invite">＋ Invite member</button>`:"")
    +card("Family directory",`<div class="table-wrap"><table class="data-table"><thead><tr><th>Member</th><th>Email</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows||`<tr><td colspan="5">${empty("No members yet","Invite your family to get started.")}</td></tr>`}</tbody></table></div>`)
    +`<div class="notice section-gap">The Platform Owner is a separate, verified platform-level identity. This browser-only demo does not implement cross-family access or secure invitations.</div>`;
  }
  function renderPlanning(){
    const schedule=state.event.schedule.map(s=>`<tr><td><strong>${escapeHtml(s.title)}</strong><br><span class="muted-text">${escapeHtml(s.description||"")}</span></td><td>${dateText(s.date)}</td><td>${escapeHtml(s.time||"TBC")}</td><td>${escapeHtml(s.owner||"Unassigned")}</td><td>${canOrganise()?`<button class="subtle-link" data-action="delete-schedule" data-id="${s.id}">Remove</button>`:"—"}</td></tr>`).join("");
    const activities=state.event.activities.map(a=>`<div class="list-row"><div class="list-icon">✦</div><div class="list-copy"><strong>${escapeHtml(a.title)}</strong><small>${escapeHtml(a.description||"Activity")}</small></div><span class="list-meta">${escapeHtml(a.duration||"")}</span></div>`).join("");
    $("#pageContent").innerHTML=pageHeading("MAKE A PLAN","Schedule & activities","Build the day in a way that works for everyone.",canOrganise()?`<button class="btn btn-secondary" data-action="add-activity">＋ Activity</button><button class="btn btn-primary" data-action="add-schedule">＋ Schedule item</button>`:"")
    +card("Event timeline",`<div class="table-wrap"><table class="data-table"><thead><tr><th>What</th><th>Date</th><th>Time</th><th>Responsible</th><th></th></tr></thead><tbody>${schedule||`<tr><td colspan="5">${empty("No schedule yet","The Organiser can add the first event item.")}</td></tr>`}</tbody></table></div>`)
    +`<div class="section-gap">${card("Games & activities",activities||empty("No activities planned","Add games, activities and family traditions."))}</div>`;
  }
  function renderFood(){
    const food=state.event.food.map(f=>`<tr><td><strong>${escapeHtml(f.item)}</strong></td><td>${escapeHtml(f.category)}</td><td>${escapeHtml(f.person)}</td><td>${escapeHtml(f.quantity||"—")}</td><td><span class="status">${escapeHtml(f.status||"Planned")}</span></td><td><button class="subtle-link" data-action="delete-food" data-id="${f.id}">Remove</button></td></tr>`).join("");
    $("#pageContent").innerHTML=pageHeading("SHARED CONTRIBUTIONS","Food contributions","Coordinate what everyone is bringing and avoid accidental duplicates.",`<button class="btn btn-primary" data-action="add-food">＋ Add contribution</button>`)
    +card("Who's bringing what?",`<div class="table-wrap"><table class="data-table"><thead><tr><th>Contribution</th><th>Category</th><th>Bringing</th><th>Quantity</th><th>Status</th><th></th></tr></thead><tbody>${food||`<tr><td colspan="6">${empty("Nothing added yet","Be the first to add a food or supply contribution.")}</td></tr>`}</tbody></table></div>`)
    +`<div class="notice section-gap">Everyone can add what they are bringing. The Organiser can coordinate the list and resolve duplicate contributions.</div>`;
  }
  function renderAttendance(){
    const rows=state.members.map(m=>`<tr><td><strong>${escapeHtml(m.name)}</strong></td><td>${escapeHtml(state.event.attendance[m.id]||"Not responded")}</td><td>${m.id===state.currentUserId?`<button class="subtle-link" data-action="rsvp">Update RSVP</button>`:"—"}</td></tr>`).join("");
    const yes=Object.values(state.event.attendance).filter(x=>x==="Yes").length,no=Object.values(state.event.attendance).filter(x=>x==="No").length,unsure=Object.values(state.event.attendance).filter(x=>x==="Unsure").length;
    $("#pageContent").innerHTML=pageHeading("WHO'S COMING?","Attendance","Keep track of who's able to make it to the celebration.",`<button class="btn btn-primary" data-action="rsvp">＋ Update my RSVP</button>`)
    +`<div class="grid grid-3"><div class="card stat-card"><div class="stat-icon">✓</div><div><div class="stat-label">Yes</div><div class="stat-value">${yes}</div></div></div><div class="card stat-card"><div class="stat-icon amber">?</div><div><div class="stat-label">Unsure</div><div class="stat-value">${unsure}</div></div></div><div class="card stat-card"><div class="stat-icon pink">×</div><div><div class="stat-label">No</div><div class="stat-value">${no}</div></div></div></div>
    <div class="section-gap">${card("Family responses",`<div class="table-wrap"><table class="data-table"><thead><tr><th>Member</th><th>Response</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`)}</div>`;
  }
  function renderKK(){
    const own=state.kk.wishlists[state.currentUserId]||[];
    const participants=state.kk.participants.map(id=>state.members.find(m=>m.id===id)).filter(Boolean);
    $("#pageContent").innerHTML=pageHeading("GIFT EXCHANGE","Kris Kringle","A private gift exchange with clear budgets and wishlists.",isHost()?`<button class="btn btn-secondary" data-action="kk-setup">Configure draw</button>`:"")
    +`<div class="grid grid-2">
      ${card("Kris Kringle status",`<div class="notice ${state.kk.enabled?"":"warning"}"><strong>${state.kk.enabled?"Kris Kringle enabled":"Not configured"}</strong><span>${state.kk.enabled?`${participants.length} participants · ${money(state.kk.budget)} budget`:"The Funding Host can configure participants and the budget."}</span></div><div class="section-gap"><p class="muted-text">${state.kk.drawn?"A demo draw has been completed.":"No draw has been completed yet."}</p></div>${isHost()?`<button class="btn btn-primary" data-action="kk-draw"> ${state.kk.drawn?"Re-run demo draw":"Run demo draw"}</button>`:""}`)}
      ${card("My wishlist",`<p class="muted-text">Add ideas for the person buying for you. In this prototype, wishlist data is stored only in this browser.</p>${own.map(x=>`<div class="list-row"><div class="list-icon">◇</div><div class="list-copy"><strong>${escapeHtml(x.name)}</strong><small>${escapeHtml(x.url||x.note||"")}</small></div></div>`).join("")||empty("Your wishlist is empty","Add a few gift ideas.")}<button class="btn btn-secondary btn-small section-gap" data-action="wishlist-add">＋ Add wishlist item</button>`)}
    </div>
    <div class="notice warning section-gap">Privacy warning: do not use this browser-only demo for a real secret draw. Real Kris Kringle assignments must be generated and stored on a secure backend with strict recipient-only access. This demo does not securely protect assignments.</div>`;
  }
  function renderBudget(){
    const spent=state.budget.expenses.reduce((s,x)=>s+Number(x.amount),0),remaining=Number(state.budget.total)-spent,pct=state.budget.total?Math.min(100,spent/state.budget.total*100):0;
    const rows=state.budget.expenses.map(e=>`<tr><td><strong>${escapeHtml(e.title)}</strong></td><td>${escapeHtml(e.category)}</td><td>${dateText(e.date)}</td><td>${money(e.amount)}</td><td>${isHost()?`<button class="subtle-link" data-action="delete-expense" data-id="${e.id}">Remove</button>`:"—"}</td></tr>`).join("");
    $("#pageContent").innerHTML=pageHeading("KEEP TRACK","Christmas budget","Understand what's allocated, what's been spent and what's left.",isHost()?`<button class="btn btn-secondary" data-action="set-budget">Set budget</button><button class="btn btn-primary" data-action="add-expense">＋ Add expense</button>`:"")
    +`<div class="grid grid-3"><div class="card"><div class="stat-label">Total budget</div><div class="stat-value">${money(state.budget.total)}</div></div><div class="card"><div class="stat-label">Spent</div><div class="stat-value">${money(spent)}</div></div><div class="card"><div class="stat-label">Remaining</div><div class="stat-value">${money(remaining)}</div></div></div>
    <div class="section-gap">${card("Budget progress",`<div class="progress"><span style="width:${pct}%"></span></div><div class="progress-caption"><span>${pct.toFixed(0)}% used</span><span>${money(spent)} of ${money(state.budget.total)}</span></div>`)}</div>
    <div class="section-gap">${card("Expenses",`<div class="table-wrap"><table class="data-table"><thead><tr><th>Description</th><th>Category</th><th>Date</th><th>Amount</th><th></th></tr></thead><tbody>${rows||`<tr><td colspan="5">${empty("No expenses recorded","Add an expense when the family starts spending.")}</td></tr>`}</tbody></table></div>`)}</div>`;
  }
  function renderAnnouncements(){
    const posts=state.event.announcements.map(a=>`<div class="list-row"><div class="list-icon">◉</div><div class="list-copy"><strong>${escapeHtml(a.title)}</strong><small>${escapeHtml(a.author)} · ${dateText(a.date)}</small><p class="muted-text">${escapeHtml(a.body)}</p></div></div>`).join("");
    $("#pageContent").innerHTML=pageHeading("FAMILY BOARD","News & announcements","Questions, family news, event updates and things people are bringing.",`<button class="btn btn-primary" data-action="quick-post">＋ New post</button>`)
    +card("Family updates",posts||empty("No posts yet","Start the conversation with a question or update."));
  }
  function renderAdmin(){
    if(!isHost()){
      $("#pageContent").innerHTML=pageHeading("RESTRICTED AREA","Host control centre","This area is available to the Funding Host.")+`<div class="notice warning">Your current demo account is not the Funding Host. The real app will enforce this permission on the backend.</div>`;
      return;
    }
    const approvals=state.approvals.map(a=>`<div class="list-row"><div class="list-icon">!</div><div class="list-copy"><strong>${escapeHtml(a.title)}</strong><small>Requested by ${escapeHtml(a.by)} · ${dateText(a.date)}</small></div><span class="status pending">${escapeHtml(a.status)}</span></div>`).join("");
    $("#pageContent").innerHTML=pageHeading("FAMILY ADMINISTRATION","Host control centre","Manage the family workspace, annual permissions and important decisions.",`<button class="btn btn-secondary" data-action="invite">＋ Invite member</button>`)
    +`<div class="grid grid-2">
      ${card("Family settings",`<div class="list-row"><div class="list-icon">♙</div><div class="list-copy"><strong>Family name</strong><small>${escapeHtml(state.family.name)}</small></div><button class="subtle-link" data-action="rename-family">Edit</button></div>
      <div class="list-row"><div class="list-icon">◉</div><div class="list-copy"><strong>Member posting</strong><small>${state.settings.memberPosts==="instant"?"Posts appear immediately":"Posts require Host approval"}</small></div><button class="subtle-link" data-action="post-settings">Change</button></div>
      <div class="list-row"><div class="list-icon">＄</div><div class="list-copy"><strong>Annual budget</strong><small>${money(state.budget.total)}</small></div><button class="subtle-link" data-action="set-budget">Edit</button></div>`)}
      ${card("Pending approvals",approvals||empty("Nothing awaiting approval","Major changes requested by delegated organisers will appear here."))}
    </div>
    <div class="grid grid-2 section-gap">
      ${card("Annual role permissions",`<p class="muted-text">After the annual draw, the Organiser and Assistant receive temporary event-management access. Full Host-equivalent delegation is a separate grant.</p><button class="btn btn-secondary btn-small" data-action="delegate">Manage temporary delegation</button>`)}
      ${card("Platform Owner access",`<div class="notice">The Platform Owner is a separate, verified platform-level account. In the production app, the Funding Host will be able to see its identity and access history.</div>`)}
    </div>
    <div class="section-gap">${card("Activity log",auditList())}</div>
    <div class="section-gap">${card("Demo data",`<p class="muted-text">Reset this browser's demo workspace and return to the setup screen. This cannot delete a real account because no real account system is connected.</p><button class="btn btn-danger btn-small" data-action="reset">Reset demo workspace</button>`)}</div>`;
  }

  const renderers={dashboard:renderDashboard,annual:renderAnnual,people:renderPeople,planning:renderPlanning,food:renderFood,attendance:renderAttendance,kriskringle:renderKK,budget:renderBudget,announcements:renderAnnouncements,admin:renderAdmin};
  const pageNames={dashboard:"Overview",annual:"This Christmas",people:"Family members",planning:"Schedule & activities",food:"Food contributions",attendance:"Attendance",kriskringle:"Kris Kringle",budget:"Budget",announcements:"News & announcements",admin:"Host control centre"};
  function render(){
    updateIdentity();
    if(!state.setupComplete){renderSetup();return;}
    $$(".nav-item[data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===currentPage));
    $("#pageCrumb").textContent=pageNames[currentPage]||"Overview";
    (renderers[currentPage]||renderDashboard)();
  }
  function renderSetup(){
    $("#pageContent").innerHTML=`<div class="setup-wrap"><div class="setup-card card"><div class="brand setup-brand"><span class="brand-mark">✳</span><span><strong>Christmas</strong><small>Together</small></span></div><p class="eyebrow">YOUR FAMILY WORKSPACE</p><h1>Let's bring Christmas together.</h1><p class="setup-desc">Create a family workspace as its Funding Host, or join a family using an invitation from its Host.</p>
    <div class="notice warning"><strong>Prototype mode.</strong><span>This website stores demo data in this browser only. Creating a demo family does not establish secure ownership or create real accounts.</span></div>
    <div class="setup-tabs"><button class="setup-tab active" data-setup-tab="create">Create a family</button><button class="setup-tab" data-setup-tab="join">Join a family</button></div>
    <div id="setupForm"><form id="createFamilyForm"><div class="field"><label>Your name</label><input name="name" required placeholder="e.g. Alex Smith"></div><div class="field"><label>Email address</label><input name="email" type="email" required placeholder="you@example.com"></div><div class="field"><label>Family name</label><input name="family" required placeholder="e.g. The Smith Family"></div><button class="btn btn-primary" type="submit" style="width:100%">Create family workspace →</button></form></div>
    <p class="setup-foot">By continuing, you understand this is a local prototype and not a secure production account system.</p></div></div>`;
    $$(".setup-tab").forEach(b=>b.addEventListener("click",()=>setupTab(b.dataset.setupTab)));
    $("#createFamilyForm").addEventListener("submit",e=>{
      e.preventDefault();const fd=new FormData(e.target),name=fd.get("name").trim(),email=fd.get("email").trim(),family=fd.get("family").trim();
      const host={id:uid(),name,email,role:"Funding Host",status:"Active"};
      state={...freshState(),setupComplete:true,currentUserId:host.id,family:{id:uid(),name,hostId:host.id,hostName:name,joinCode:Math.random().toString(36).slice(2,8).toUpperCase()},members:[host],year:YEAR};
      log("Family workspace created","Demo family created in this browser");save();toast("Your demo family workspace is ready.");render();
    });
  }
  function setupTab(tab){
    $$(".setup-tab").forEach(b=>b.classList.toggle("active",b.dataset.setupTab===tab));
    if(tab==="create"){
      $("#setupForm").innerHTML=`<form id="createFamilyForm"><div class="field"><label>Your name</label><input name="name" required placeholder="e.g. Alex Smith"></div><div class="field"><label>Email address</label><input name="email" type="email" required placeholder="you@example.com"></div><div class="field"><label>Family name</label><input name="family" required placeholder="e.g. The Smith Family"></div><button class="btn btn-primary" type="submit" style="width:100%">Create family workspace →</button></form>`;
      $("#createFamilyForm").addEventListener("submit",e=>{e.preventDefault();const fd=new FormData(e.target),name=fd.get("name").trim(),email=fd.get("email").trim(),family=fd.get("family").trim();const host={id:uid(),name,email,role:"Funding Host",status:"Active"};state={...freshState(),setupComplete:true,currentUserId:host.id,family:{id:uid(),name,hostId:host.id,hostName:name,joinCode:Math.random().toString(36).slice(2,8).toUpperCase()},members:[host],year:YEAR};log("Family workspace created");save();toast("Your demo family workspace is ready.");render();});
    }else{
      $("#setupForm").innerHTML=`<form id="joinFamilyForm"><div class="field"><label>Your name</label><input name="name" required placeholder="e.g. Jamie Smith"></div><div class="field"><label>Email address</label><input name="email" type="email" required placeholder="you@example.com"></div><div class="field"><label>Family invitation code</label><input name="code" required placeholder="Enter your invitation code"></div><button class="btn btn-primary" type="submit" style="width:100%">Join family workspace →</button></form><p class="muted-text" style="font-size:10px">Joining only works when a family already exists in this same browser's demo storage. Real invitations require a backend.</p>`;
      $("#joinFamilyForm").addEventListener("submit",e=>{e.preventDefault();const fd=new FormData(e.target),code=fd.get("code").trim().toUpperCase();if(!state.family||state.family.joinCode!==code){toast("That demo invitation code was not found in this browser.",true);return;}const member={id:uid(),name:fd.get("name").trim(),email:fd.get("email").trim(),role:"Family Member",status:"Active"};state.members.push(member);state.currentUserId=member.id;state.setupComplete=true;log("Family member joined",member.name);save();render();});
    }
  }

  function openModal(title,body,eyebrow="WORKSPACE"){
    $("#modalTitle").textContent=title;$("#modalEyebrow").textContent=eyebrow;$("#modalBody").innerHTML=body;$("#modalBackdrop").classList.remove("hidden");
  }
  function closeModal(){$("#modalBackdrop").classList.add("hidden");}
  function formShell(fields,submitText="Save"){
    return `<form id="genericForm">${fields}<div class="form-actions"><button type="button" class="btn btn-secondary" id="cancelModal">Cancel</button><button class="btn btn-primary" type="submit">${submitText}</button></div></form>`;
  }
  function field(label,name,placeholder="",type="text",value=""){return `<div class="field"><label>${label}</label><input name="${name}" type="${type}" placeholder="${placeholder}" value="${escapeHtml(value)}" required></div>`;}
  function action(name,id){return `data-action="${name}"${id?` data-id="${id}"`:""}`;}
  function handleAction(a){
    const id=a.dataset.id;
    switch(a.dataset.action){
      case "quick-post": openModal("Share with the family",formShell(field("Post title","title","A quick update")+`<div class="field"><label>Message</label><textarea name="body" required placeholder="What's happening?"></textarea></div><div class="field"><label>Post type</label><select name="type"><option>Family news</option><option>Question</option><option>What I'm bringing</option><option>Event update</option></select></div>`,"Publish"));$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);state.event.announcements.unshift({id:uid(),title:f.get("title"),body:f.get("body"),type:f.get("type"),author:currentUser().name,date:new Date().toISOString().slice(0,10)});log("Published a family post",f.get("title"));save();closeModal();render();toast("Your update has been added.");};break;
      case "invite": openModal("Invite a family member",`<div class="notice warning">Demo invitation only. The code works only in this browser and is not a secure invitation.</div>${formShell(field("Member name","name","Their name")+field("Email address","email","name@example.com","email"),"Create demo invitation")}`);$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),member={id:uid(),name:f.get("name"),email:f.get("email"),role:"Family Member",status:"Invited"};state.members.push(member);log("Created member invitation",member.name);save();closeModal();render();toast(`Demo member added. Join code: ${state.family.joinCode}`);};break;
      case "edit-event": openModal("Edit event details",formShell(field("Event date","date","","date",state.event.date)+field("Location","location","Enter a location", "text",state.event.location)+field("Draw date","drawDate","","date",state.event.drawDate),"Save details"));$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);state.event.date=f.get("date");state.event.location=f.get("location");state.event.drawDate=f.get("drawDate");log("Updated annual event details");save();closeModal();render();toast("Event details updated.");};break;
      case "draw-roles": {
        if(!isHost())return toast("Only the Funding Host can run the draw.",true);
        const eligible=state.members.filter(m=>m.role!=="Funding Host"&&m.status==="Active");
        if(eligible.length<2)return toast("You need at least two active non-Host members for this demo draw.",true);
        openModal("Review annual role draw",`<div class="notice warning">Demo draw only. The production draw must run on the secure backend with saved eligibility, exclusions and rotation history.</div><p class="muted-text">Eligible demo members: ${eligible.map(m=>escapeHtml(m.name)).join(", ")}</p><p class="muted-text">The previous Assistant promotion and previous Organiser exclusion are not yet implemented in this prototype.</p><div class="form-actions"><button class="btn btn-secondary" id="cancelModal">Cancel</button><button class="btn btn-primary" id="confirmDraw">Confirm demo draw</button></div>`);
        $("#confirmDraw").onclick=()=>{const shuffled=[...eligible].sort(()=>Math.random()-.5);state.members.forEach(m=>{if(["Event Organiser","Assistant Organiser"].includes(m.role))m.role="Family Member";});shuffled[0].role="Event Organiser";shuffled[1].role="Assistant Organiser";state.event.status="drawn";log("Completed demo annual role draw",`${shuffled[0].name} / ${shuffled[1].name}`);save();closeModal();render();toast("Demo roles assigned.");};break;
      }
      case "add-schedule": if(!canOrganise())return toast("You do not have permission to edit the schedule.",true);openModal("Add schedule item",formShell(field("Activity","title","e.g. Family lunch")+field("Date","date","","date",state.event.date)+field("Time","time","e.g. 12:30 pm")+field("Responsible person","owner","Name")+`<div class="field full"><label>Description</label><textarea name="description" placeholder="Add details"></textarea></div>`,"Add to schedule"));$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);state.event.schedule.push({id:uid(),title:f.get("title"),date:f.get("date"),time:f.get("time"),owner:f.get("owner"),description:f.get("description")});state.event.schedule.sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));log("Added schedule item",f.get("title"));save();closeModal();render();};break;
      case "delete-schedule": state.event.schedule=state.event.schedule.filter(x=>x.id!==id);log("Removed schedule item");save();render();toast("Schedule item removed.");break;
      case "add-activity": openModal("Add activity",formShell(field("Activity name","title","e.g. Family trivia")+field("Duration","duration","e.g. 30 minutes")+`<div class="field full"><label>Description and rules</label><textarea name="description"></textarea></div>`,"Add activity"));$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);state.event.activities.push({id:uid(),title:f.get("title"),duration:f.get("duration"),description:f.get("description")});log("Added activity",f.get("title"));save();closeModal();render();};break;
      case "add-food": openModal("Add a contribution",formShell(field("What are you bringing?","item","e.g. Pavlova")+`<div class="field"><label>Category</label><select name="category"><option>Main</option><option>Snacks</option><option>Dessert</option><option>Drinks</option><option>Equipment</option><option>Supplies</option></select></div>`+field("Quantity","quantity","e.g. 1 large") +field("Who is bringing it?","person", "Your name"),"Add contribution"));$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);state.event.food.push({id:uid(),item:f.get("item"),category:f.get("category"),quantity:f.get("quantity"),person:f.get("person"),status:"Planned"});log("Added food contribution",f.get("item"));save();closeModal();render();};break;
      case "delete-food": state.event.food=state.event.food.filter(x=>x.id!==id);save();render();toast("Contribution removed.");break;
      case "rsvp": openModal("Your attendance",`<form id="genericForm"><div class="field"><label>Can you attend?</label><select name="answer"><option>Yes</option><option>No</option><option>Unsure</option></select></div><div class="form-actions"><button type="button" class="btn btn-secondary" id="cancelModal">Cancel</button><button class="btn btn-primary">Save RSVP</button></div></form>`);$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);state.event.attendance[state.currentUserId]=f.get("answer");log("Updated RSVP",f.get("answer"));save();closeModal();render();};break;
      case "set-budget": openModal("Set family budget",formShell(field("Total budget (AUD)","total","1500","number",state.budget.total),"Save budget"));$("#genericForm").onsubmit=e=>{e.preventDefault();state.budget.total=Number(new FormData(e.target).get("total"));log("Updated event budget");save();closeModal();render();};break;
      case "add-expense": openModal("Add expense",formShell(field("Description","title","e.g. Decorations")+field("Amount (AUD)","amount","0","number")+`<div class="field"><label>Category</label><select name="category"><option>Food</option><option>Decorations</option><option>Activities</option><option>Gifts</option><option>Kris Kringle</option><option>Other</option></select></div>`+field("Date","date","","date",new Date().toISOString().slice(0,10)),"Add expense"));$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);state.budget.expenses.push({id:uid(),title:f.get("title"),amount:Number(f.get("amount")),category:f.get("category"),date:f.get("date")});log("Added expense",f.get("title"));save();closeModal();render();};break;
      case "delete-expense": state.budget.expenses=state.budget.expenses.filter(x=>x.id!==id);save();render();break;
      case "wishlist-add": openModal("Add wishlist idea",formShell(field("Gift idea","name","What would you like?")+field("Product link (optional)","url","https://"),"Add to wishlist"));$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);(state.kk.wishlists[state.currentUserId] ||= []).push({name:f.get("name"),url:f.get("url")});save();closeModal();render();};break;
      case "kk-setup": openModal("Configure Kris Kringle",`<div class="notice warning">This is a local demo configuration. Do not use it for real secret assignments.</div>${formShell(field("Gift budget (AUD)","budget","50","number",state.kk.budget)+`<div class="field"><label>Enable Kris Kringle</label><select name="enabled"><option value="yes">Enabled</option><option value="no">Disabled</option></select></div>`,"Save configuration")}`);$("#genericForm").onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);state.kk.budget=Number(f.get("budget"));state.kk.enabled=f.get("enabled")==="yes";state.kk.participants=state.members.filter(m=>m.role!=="Funding Host").map(m=>m.id);log("Updated Kris Kringle settings");save();closeModal();render();};break;
      case "kk-draw": if(!isHost())return; if(!state.kk.enabled)return toast("Enable Kris Kringle first.",true);if(state.kk.participants.length<2)return toast("Add at least two participants.",true);openModal("Kris Kringle demo draw",`<div class="notice warning">This draw is not private or secure. Do not use the result for a real gift exchange.</div><p class="muted-text">The production version will use a server-side draw with privacy checks, exclusions and group rules.</p><div class="form-actions"><button class="btn btn-secondary" id="cancelModal">Cancel</button><button class="btn btn-primary" id="confirmKK">Run demo draw</button></div>`);$("#confirmKK").onclick=()=>{const p=[...state.kk.participants];let shuffled=[...p].sort(()=>Math.random()-.5);if(shuffled.some((x,i)=>x===p[i]))shuffled=shuffled.slice(1).concat(shuffled.slice(0,1));state.kk.assignments=p.map((giver,i)=>({giver,recipient:shuffled[i]}));state.kk.drawn=true;log("Ran demo Kris Kringle draw");save();closeModal();render();toast("Demo draw completed. Results are not private.");};break;
      case "rename-family": openModal("Rename family",formShell(field("Family name","name","Family name", "text",state.family.name),"Save name"));$("#genericForm").onsubmit=e=>{e.preventDefault();state.family.name=new FormData(e.target).get("name");log("Renamed family workspace");save();closeModal();render();};break;
      case "post-settings": openModal("Member posting settings",`<form id="genericForm"><div class="field"><label>How should member posts work?</label><select name="mode"><option value="instant" ${state.settings.memberPosts==="instant"?"selected":""}>Publish immediately</option><option value="approval" ${state.settings.memberPosts==="approval"?"selected":""}>Require Host approval</option></select></div><div class="form-actions"><button type="button" class="btn btn-secondary" id="cancelModal">Cancel</button><button class="btn btn-primary">Save settings</button></div></form>`);$("#genericForm").onsubmit=e=>{e.preventDefault();state.settings.memberPosts=new FormData(e.target).get("mode");log("Changed member posting settings");save();closeModal();render();};break;
      case "delegate": openModal("Temporary administrative delegation",`<div class="notice warning">In this prototype this is an explanatory screen only. Real delegation must be granted and enforced by the backend, with scope, expiry, approval and revocation.</div><p class="muted-text">The Funding Host can separately grant temporary Host-equivalent access to an Event Organiser or Assistant. It never transfers ownership or Platform Owner privileges.</p><button class="btn btn-secondary" id="cancelModal">Close</button>`);break;
      case "member-menu": {
        const m=state.members.find(x=>x.id===id);if(!m)return;
        openModal(`Manage ${m.name}`,`<p class="muted-text">Current role: <strong>${escapeHtml(m.role)}</strong></p><div class="field"><label>Demo role</label><select id="roleChange"><option>Family Member</option><option>Event Organiser</option><option>Assistant Organiser</option></select></div><div class="notice warning">Role editing here is for interface testing only. In production, annual roles must be assigned by the secure draw or explicit Host workflow.</div><div class="form-actions"><button class="btn btn-secondary" id="cancelModal">Cancel</button><button class="btn btn-primary" id="saveRole">Save demo role</button></div>`);
        $("#saveRole").onclick=()=>{const role=$("#roleChange").value;if(m.role==="Funding Host")return toast("The Funding Host cannot be changed here.",true);m.role=role;log("Changed demo member role",`${m.name}: ${role}`);save();closeModal();render();};break;
      }
      case "reset": openModal("Reset demo workspace?",`<p class="muted-text">This removes the demo workspace saved in this browser and returns to the setup screen.</p><div class="form-actions"><button class="btn btn-secondary" id="cancelModal">Cancel</button><button class="btn btn-danger" id="confirmReset">Reset demo</button></div>`);$("#confirmReset").onclick=()=>{localStorage.removeItem(STORAGE_KEY);state=freshState();currentPage="dashboard";closeModal();render();toast("Demo workspace reset.");};break;
    }
  }

  document.addEventListener("click",e=>{
    const nav=e.target.closest("[data-page]");if(nav){currentPage=nav.dataset.page;render();$("#sidebar").classList.remove("open");return;}
    const go=e.target.closest("[data-go]");if(go){currentPage=go.dataset.go;render();return;}
    const act=e.target.closest("[data-action]");if(act){handleAction(act);return;}
    if(e.target.id==="cancelModal"||e.target.id==="modalClose")closeModal();
  });
  $("#modalClose").addEventListener("click",closeModal);
  $("#modalBackdrop").addEventListener("click",e=>{if(e.target.id==="modalBackdrop")closeModal();});
  $("#mobileMenu").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
  $("#notificationsButton").addEventListener("click",()=>toast("You're all caught up."));
  $("#profileMenu").addEventListener("click",()=>toast("Profile settings will be added in the account phase."));
  $("#topProfile").addEventListener("click",()=>toast(`${currentUser()?.name||"Guest"} · ${currentUser()?.role||"Not signed in"}`));
  render();
})();