// Christmas Together. All shared data lives in Supabase, where Row Level Security enforces access.
// Nothing here is a security boundary: hiding a button is only a convenience.
import createFeatures from "./features.js?v=20261226b";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const cfg = window.CT_CONFIG || {};
const backendReady = Boolean(
  cfg.SUPABASE_URL?.startsWith("https://") && !cfg.SUPABASE_URL.includes("YOUR_") &&
  cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_"));
const YEAR = new Date().getFullYear();
const hashParams = new URLSearchParams(location.hash.slice(1));
const recovering = hashParams.get("type") === "recovery";
const linkError = hashParams.get("error_description");
let db = null;
const S = {};

const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ok = ({ data, error }) => { if (error) throw error; return data; };
function friendly(e) {
  const text = e?.message || "Something went wrong. Please try again.";
  if (/failed to fetch|networkerror|load failed/i.test(text)) return "Can't reach the family server. Check your connection and try again.";
  if (/admin_until|is_platform_owner|family_people/.test(text) && /does not exist|could not find/i.test(text)) return "The database needs an update. The site owner should run supabase/migrations/003_family_features.sql in Supabase.";
  if (/row-level security|permission denied/i.test(text)) return "You don't have permission to do that.";
  return text;
}
const money = (cents) => new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(cents / 100);
const shortDate = (value) => new Date(value).toLocaleDateString("en-AU", { day: "numeric", month: "short" });

function show(id) {
  ["loading", "welcome", "auth", "setup", "workspace"].forEach((x) => $("#" + x).classList.toggle("hide", x !== id));
  window.scrollTo(0, 0);
}
function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3200);
}
// Run an async action with its button disabled, so a double tap cannot submit twice.
async function busy(button, action) {
  if (button?.disabled) return;
  if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); }
  try { await action(); }
  catch (err) { toast(friendly(err)); }
  finally { if (button) { button.disabled = false; button.removeAttribute("aria-busy"); } }
}

/* ---------- Sign in, sign up, password reset ---------- */
const AUTH = {
  login: { kicker: "WELCOME BACK", title: "Log in", sub: "Pick up where your family left off.", submit: "Log in", fields: ["email", "password"] },
  signup: { kicker: "A PLACE FOR YOUR FAMILY", title: "Create your account", sub: "Start making room for the moments that matter.", submit: "Create account", fields: ["name", "email", "password"] },
  forgot: { kicker: "PASSWORD HELP", title: "Reset password", sub: "We'll email you a link to choose a new one.", submit: "Send reset link", fields: ["email"] },
  reset: { kicker: "PASSWORD HELP", title: "New password", sub: "Choose a password with at least 8 characters.", submit: "Save password", fields: ["password"] },
};
function formMessage(text, good = false) {
  const el = $("#autherror");
  el.textContent = text;
  el.classList.toggle("good", good);
}
function auth(mode) {
  S.mode = mode;
  const m = AUTH[mode];
  $("#auth-kicker").textContent = m.kicker;
  $("#auth-title").textContent = m.title;
  $("#auth-sub").textContent = m.sub;
  $("#emailbutton").textContent = m.submit;
  for (const f of ["name", "email", "password"]) {
    const on = m.fields.includes(f);
    $("#f-" + f).classList.toggle("hide", !on);
    $("#" + f).disabled = !on;
    $("#" + f).required = on;
  }
  const password = $("#password");
  password.value = "";
  password.type = "password";
  $('[data-for="password"]').textContent = "Show";
  password.autocomplete = mode === "login" ? "current-password" : "new-password";
  if (mode === "login") password.removeAttribute("minlength"); else password.minLength = 8;
  $("#switch").innerHTML = {
    login: 'New here? <button type="button" data-go="signup">Create an account</button><br><button type="button" data-go="forgot">Forgot your password?</button>',
    signup: 'Already have an account? <button type="button" data-go="login">Log in</button>',
    forgot: '<button type="button" data-go="login">Back to log in</button>',
    reset: "",
  }[mode];
  const providers = (mode === "login" || mode === "signup") && db ? cfg.OAUTH_PROVIDERS || [] : [];
  $("#providers").innerHTML = providers.length
    ? providers.map((p) => `<button type="button" class="provider" data-act="oauth" data-provider="${esc(p)}">Continue with ${esc(p[0].toUpperCase() + p.slice(1))}</button>`).join("") + '<div class="or">or continue with email</div>'
    : "";
  $("#emailbutton").disabled = !db;
  formMessage(db ? "" : backendReady ? "Can't reach the family server. Check your connection and reload." : "Accounts aren't switched on yet. The site owner still needs to connect Supabase.");
  show("auth");
}
$("#emailform").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!db) return;
  busy($("#emailbutton"), async () => {
    const name = $("#name").value.trim(), email = $("#email").value.trim(), password = $("#password").value;
    const back = location.origin + location.pathname;
    formMessage("");
    try {
      if (S.mode === "signup") {
        const data = ok(await db.auth.signUp({ email, password, options: { emailRedirectTo: back, data: { display_name: name } } }));
        if (!data.session) return formMessage("Check your email to confirm your account, then log in.", true);
      } else if (S.mode === "login") {
        ok(await db.auth.signInWithPassword({ email, password }));
      } else if (S.mode === "forgot") {
        ok(await db.auth.resetPasswordForEmail(email, { redirectTo: back }));
        return formMessage("If that email has an account, a reset link is on its way.", true);
      } else {
        ok(await db.auth.updateUser({ password }));
        history.replaceState(null, "", back);
        toast("Password updated.");
      }
      $("#password").value = "";
      await route();
    } catch (err) { formMessage(friendly(err)); }
  });
});

/* ---------- Where does a signed-in person belong? ---------- */
async function route() {
  show("loading");
  try {
    const { session } = ok(await db.auth.getSession());
    if (!session) return show("welcome");
    S.uid = session.user.id;
    S.email = session.user.email || "";
    const profile = ok(await db.from("profiles").select("display_name,phone").eq("id", S.uid).maybeSingle());
    if (!profile) throw new Error("Your profile is missing. The site owner needs to run database migration 002.");
    S.name = profile.display_name || S.email.split("@")[0];
    S.phone = profile.phone || "";
    const mine = ok(await db.from("family_members").select("family_id,status,admin_until").eq("user_id", S.uid).order("joined_at"));
    S.platformOwner = ok(await db.rpc("is_platform_owner"));
    const active = mine.find((m) => m.status === "active");
    const pending = mine.find((m) => m.status === "pending");
    if (active) {
      S.familyId = active.family_id;
      S.family = ok(await db.from("families").select("name").eq("id", S.familyId).single()).name;
      S.eventId = ok(await db.rpc("current_event", { fid: S.familyId, yr: YEAR }));
      return enter();
    }
    if (pending) { S.familyId = pending.family_id; return waiting(); }
    onboarding();
  } catch (err) {
    setupScreen("SOMETHING WENT WRONG", `<h1>We couldn't<br><em>load that.</em></h1><p>${esc(friendly(err))}</p><div class="setup-actions"><button class="dark" data-act="retry">Try again</button></div>`, 0);
  }
}

/* ---------- Joining a family ---------- */
function setupScreen(label, html, progress) {
  $("#step").textContent = label;
  $("#bar").style.width = progress + "%";
  $("#setupbody").innerHTML = html;
  show("setup");
}
function onboarding() {
  setupScreen("ACCOUNT SETUP · 1 OF 2", `<small>YOUR FAMILY SPACE</small><h1>Where do you<br><em>belong?</em></h1><p>Create a family space or join one you've been invited to.</p>
    <button class="option" data-act="choose" data-mode="create"><b>Create a family</b><span>Set up a family space and become its Funding Host.</span></button>
    <button class="option" data-act="choose" data-mode="join"><b>Join a family</b><span>Use an invitation code from your family's Host.</span></button>
    ${S.platformOwner ? '<button class="option" data-act="platform-setup"><b>Platform administration</b><span>See family spaces and reassign a Funding Host.</span></button>' : ""}`, 50);
}
function familyStep(mode) {
  const create = mode === "create";
  setupScreen("ACCOUNT SETUP · 2 OF 2", `<small>ONE LAST THING</small><h1>${create ? "Name your" : "Join your"}<br><em>family space.</em></h1>
    <p>${create ? "Choose a name your family will recognise. You will become its Funding Host." : "Enter the invitation code from your family's Host."}</p>
    <form id="joinform" data-mode="${mode}"><label for="familyinput">${create ? "Family name" : "Invitation code"}</label>
    <input id="familyinput" required minlength="2" maxlength="80" autocomplete="off" ${create ? "" : 'autocapitalize="off" autocorrect="off" spellcheck="false"'} placeholder="${create ? "e.g. The Taylor Family" : "Invitation code"}">
    <div class="setup-actions"><button type="button" class="back" data-act="setup-back">Back</button><button type="submit" class="dark">Continue</button></div></form>`, 100);
  $("#familyinput").focus();
}
function waiting() {
  setupScreen("ALMOST THERE", `<small>REQUEST SENT</small><h1>Waiting for<br><em>your Host.</em></h1><p>Your family's Funding Host needs to approve you before you can see anything.</p>
    <div class="setup-actions"><button class="back" data-act="cancel-request">Cancel request</button><button class="dark" data-act="recheck">Check again</button></div>`, 100);
}
async function platformSetup() {
  const list = await features.views.platform();
  setupScreen("PLATFORM ADMINISTRATION", `<small>PLATFORM OWNER</small><h1>Family<br><em>spaces.</em></h1>${list}<div class="setup-actions"><button class="back" data-act="setup-back">Back</button></div>`, 100);
}

/* ---------- Workspace ---------- */
const meta = {
  home: ["YOUR FAMILY CHRISTMAS", "A Christmas together"], schedule: ["THE PLAN", "Christmas schedule"],
  updates: ["KEEP IN TOUCH", "Family updates"], food: ["AROUND THE TABLE", "Food & bringing"],
  attendance: ["WHO'S COMING", "Attendance"], kk: ["A LITTLE SURPRISE", "Kris Kringle"],
  wishlist: ["A FEW WISHES", "My wishlist"], memories: ["LITTLE MOMENTS", "Memories"],
  budget: ["THE PRACTICAL BITS", "Budget"], members: ["YOUR PEOPLE", "Family members"],
  roles: ["WHO'S ORGANISING", "Annual roles"], host: ["FAMILY ADMINISTRATION", "Host control centre"],
  notices: ["FOR YOU", "Notifications"], platform: ["PLATFORM OWNER", "Family spaces"],
  profile: ["YOUR ACCOUNT", "Profile"],
};
const roleLabel = () => S.host ? "Funding Host" : S.admin ? "Administrator" : S.organiser ? "Organiser" : S.assistant ? "Assistant organiser" : "Member";
function identity() {
  const initial = (text) => [...text.trim().replace(/^the\s+/i, "")][0]?.toUpperCase() || "C";
  $("#familyname").innerHTML = `${esc(S.family)}<small>Family space</small>`;
  $("#familyinitial").textContent = initial(S.family);
  $("#username").innerHTML = `${esc(S.name)}<small>${roleLabel()}</small>`;
  $("#avatar").textContent = [...S.name.trim()][0]?.toUpperCase() || "?";
  $("#hostlink").classList.toggle("hide", !S.host);
  $("#platformlink").classList.toggle("hide", !S.platformOwner);
}
function bell(count) {
  $("#bellcount").textContent = count > 9 ? "9+" : count;
  $("#bellcount").classList.toggle("hide", !count);
  $("#bell").setAttribute("aria-label", count ? `Notifications, ${count} new` : "Notifications");
}
// Roles can change while the app is open, so they are read again on every page.
async function refreshRole() {
  const [mine, roles, unread] = await Promise.all([
    db.from("family_members").select("role,status,admin_until").eq("family_id", S.familyId).eq("user_id", S.uid).maybeSingle().then(ok),
    db.from("event_roles").select("organiser_id,assistant_id").eq("event_id", S.eventId).maybeSingle().then(ok),
    db.from("notifications").select("id").eq("family_id", S.familyId).is("read_at", null).limit(100).then(ok),
  ]);
  if (mine?.status !== "active") return false;
  S.host = mine.role === "funding_host";
  S.admin = S.host || (mine.role === "delegated_admin" && Date.parse(mine.admin_until) > Date.now());
  S.organiser = roles?.organiser_id === S.uid;
  S.assistant = roles?.assistant_id === S.uid;
  S.manager = S.admin || S.organiser || S.assistant;
  identity();
  bell(unread.length);
  return true;
}
function enter() {
  S.admin = S.host = S.organiser = S.assistant = S.manager = false;
  identity();
  bell(0);
  $("#year").textContent = YEAR;
  show("workspace");
  history.replaceState({ ct: "home" }, "");
  return page("home");
}
function setMenu(open) {
  $("#sidebar").classList.toggle("open", open);
  $("#backdrop").classList.toggle("open", open);
  $("#menu").setAttribute("aria-expanded", String(open));
}
let renderCount = 0;
async function page(name, { push = true } = {}) {
  const next = meta[name] ? name : "home";
  const changed = next !== S.page;
  if (changed) S.revealed = false;
  S.page = next;
  const mine = ++renderCount;
  $("#kicker").textContent = meta[S.page][0];
  $("#title").textContent = meta[S.page][1];
  $$("[data-page]").forEach((x) => x.classList.toggle("selected", x.dataset.page === S.page));
  setMenu(false);
  // Keeps the phone's Back button inside the app.
  if (push && history.state?.ct !== S.page) history.pushState({ ct: S.page }, "");
  const content = $("#content");
  if (changed) { content.innerHTML = '<div class="empty">Loading…</div>'; window.scrollTo(0, 0); }
  try {
    if (!(await refreshRole())) return route();
    const html = await views[S.page]();
    if (mine === renderCount) content.innerHTML = html;
  } catch (err) {
    if (mine === renderCount) content.innerHTML = `<div class="empty">${esc(friendly(err))}<br><button class="smallbtn" data-page="${S.page}">Try again</button></div>`;
  }
}
const refresh = () => $("#workspace").classList.contains("hide") ? platformSetup() : page(S.page);

/* ---------- Data ---------- */
const roster = async () => ok(await db.rpc("family_people", { fid: S.familyId }));
const activeOnly = (people) => people.filter((p) => p.status === "active");
const names = (people) => new Map(people.map((p) => [p.user_id, p.display_name]));
const eventRows = (table, columns) => db.from(table).select(columns).eq("event_id", S.eventId);
const scheduleRows = async () => ok(await eventRows("event_schedule", "id,time_of_day,title,details").order("time_of_day", { nullsFirst: false }));
const updateRows = async () => ok(await eventRows("announcements", "id,title,body,author_id,published_at").order("created_at", { ascending: false }));
const foodRows = async () => ok(await eventRows("contributions", "id,title,category,quantity,brought_by,created_by").order("created_at"));
const eventInfo = async () => ok(await db.from("annual_events").select("event_date,location").eq("id", S.eventId).single());
async function saveDay(date, place) {
  // Noon UTC keeps the chosen calendar day when the value is read back.
  const saved = ok(await db.from("annual_events").update({ event_date: date ? date + "T12:00:00Z" : null, location: place || null }).eq("id", S.eventId).select("id"));
  if (!saved.length) throw new Error("You don't have permission to do that.");
}

const timeLabel = (t) => {
  if (!t) return "Any time";
  const [h, m] = t.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" });
};
const dayLabel = (day) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" });
};
function daysUntil(day) {
  const [y, m, d] = day.split("-").map(Number);
  const now = new Date();
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
// Once the celebration has passed, count towards the next Christmas.
function countdown(day) {
  const days = daysUntil(day);
  if (days > 0) return [days, "Days to go"];
  if (days === 0) return ["Today", "It's here"];
  const next = daysUntil(`${YEAR}-12-25`) > 0 ? YEAR : YEAR + 1;
  return [daysUntil(`${next}-12-25`), `Days to Christmas ${next}`];
}

/* ---------- Shared pieces ---------- */
const head = (title, button = "") => `<div class="sectionhead"><h3>${title}</h3>${button}</div>`;
const addButton = (act, label) => `<button class="smallbtn dark" data-act="${act}">${label}</button>`;
const actButton = (act, label, data = "", dark = false) => `<button class="smallbtn${dark ? " dark" : ""}" data-act="${act}" ${data}>${label}</button>`;
const removeButton = (act, id, label) => `<button class="back remove" data-act="${act}" data-id="${esc(id)}" aria-label="Remove ${esc(label)}">×</button>`;
const empty = (text) => `<div class="empty">${text}</div>`;
const scheduleRow = (e, canRemove) => `<div class="row"><span class="time">${esc(timeLabel(e.time_of_day))}</span><div class="grow"><b>${esc(e.title)}</b><small>${esc(e.details)}</small></div>${canRemove ? removeButton("delete-item", e.id, e.title) : ""}</div>`;
function wishRow(x, removable) {
  const detail = [x.notes, x.alternative && "Or instead: " + x.alternative, x.estimated_price != null && "About " + money(x.estimated_price * 100)].filter(Boolean).join(" · ");
  const link = /^https?:\/\//i.test(x.product_url || "") ? `<a class="wishlink" href="${esc(x.product_url)}" target="_blank" rel="noopener noreferrer">View link</a>` : "";
  return `<div class="row"><div class="grow"><b>${esc(x.title)}</b><small>${esc(detail)}</small>${link}</div>${removable ? removeButton("delete-wish", x.id, x.title) : ""}</div>`;
}
const nudge = (text, to, label) => `<section class="panel nudge"><p>${text}</p><button class="smallbtn dark" data-page="${to}">${label}</button></section>`;

const ACTIVITY = {
  "family.created": "created the family", "invite.created": "made an invitation code", "invite.accepted": "used an invitation code",
  "member.approved": "approved", "member.removed": "removed", "admin.granted": "gave administrator access to", "admin.revoked": "ended administrator access for",
  "roles.drawn": "drew the organisers", "roles.overridden": "chose the organisers", "draw.eligibility": "changed the organiser draw for",
  "gift.created": "started Kris Kringle", "gift.drawn": "drew the Kris Kringle names", "gift.reset": "reset the Kris Kringle draw",
  "money.insert": "added money record", "money.update": "changed money record", "money.delete": "deleted money record",
  "platform.host_changed": "changed the Funding Host to",
};
function activity(row, who) {
  const d = row.details || {};
  const actor = who.get(row.actor_id) || (row.action.startsWith("platform.") ? "The Platform Owner" : "A former member");
  const target = row.target_type === "user" ? " " + (who.get(row.target_id) || "a former member") : "";
  const extra = [d.year && `for ${d.year}`, d.title, d.amount_cents && money(d.amount_cents), d.reason && `“${d.reason}”`].filter(Boolean).join(" · ");
  return `${actor} ${ACTIVITY[row.action] || row.action}${target}${extra ? " · " + extra : ""}`;
}

/* ---------- Pages ---------- */
const views = {
  async home() {
    const [items, people, food, updates, info, rsvp, years] = await Promise.all([scheduleRows(), roster(), foodRows(), updateRows(), eventInfo(),
      db.from("attendance").select("response").eq("event_id", S.eventId).eq("user_id", S.uid).maybeSingle().then(ok),
      db.rpc("role_history", { fid: S.familyId }).then(ok)]);
    const day = info.event_date?.slice(0, 10) || `${YEAR}-12-25`;
    const [count, label] = countdown(day);
    const organisers = years.find((y) => y.event_year === YEAR);
    const news = updates.filter((u) => u.published_at).slice(0, 2);
    const prompt = daysUntil(day) < 0 ? nudge("How was the day? Add your photos while they're fresh.", "memories", "Add photos")
      : rsvp ? "" : nudge("Can you make it? Let your family know.", "attendance", "Answer now");
    return `<section class="hero"><div><small>CHRISTMAS ${YEAR}</small><h2>It's the little things<br>we do <em>together.</em></h2><p>${esc(dayLabel(day))}${info.location ? " · " + esc(info.location) : ""}${organisers ? `<br>Organised by ${esc(organisers.organiser_name)} with ${esc(organisers.assistant_name)}` : ""}</p></div></section>
      ${prompt}
      ${head("The day, at a glance", '<button class="smallbtn" data-page="schedule">Full schedule →</button>')}
      <div class="columns"><section class="panel"><h3>Coming up</h3>${items.slice(0, 3).map((e) => scheduleRow(e, false)).join("") || empty("Nothing planned just yet.")}</section>
      <section class="panel"><h3>At a glance</h3><div class="stats"><div class="stat"><strong>${activeOnly(people).length}</strong><span>Members</span></div><div class="stat"><strong>${food.length}</strong><span>Contributions</span></div><div class="stat"><strong>${count}</strong><span>${label}</span></div></div></section></div>
      ${head("From the family", '<button class="smallbtn" data-page="updates">See all →</button>')}
      <section class="panel">${news.map((u) => `<div class="row"><div><b>${esc(u.title)}</b><small>${esc(u.body)}</small></div></div>`).join("") || empty("No family updates yet.")}</section>`;
  },
  async schedule() {
    const [items, info] = await Promise.all([scheduleRows(), eventInfo()]);
    const when = info.event_date ? dayLabel(info.event_date.slice(0, 10)) : "Date not set";
    return `<section class="panel"><div class="row plain"><div class="grow"><b>${esc(when)}</b><small>${esc(info.location || "Place not set")}</small></div>${S.manager ? actButton("edit-day", "Edit") : ""}</div></section>
      ${head("The plan for the day", S.manager ? addButton("add-item", "+ Add an item") : "")}<section class="panel">${items.map((e) => scheduleRow(e, S.manager)).join("") || empty("Nothing planned just yet.")}</section>`;
  },
  async updates() {
    const [updates, people] = await Promise.all([updateRows(), roster()]);
    const who = names(people);
    return head("What's happening", addButton("add-update", "+ Write an update")) +
      (updates.map((u) => `<section class="panel">${u.published_at ? "" : '<span class="badge">Waiting for approval</span>'}<b>${esc(u.title)}</b><p>${esc(u.body)}</p><small>${esc(who.get(u.author_id) || "Former member")}</small>
        <div class="rowactions">${S.manager && !u.published_at ? actButton("publish", "Approve", `data-id="${esc(u.id)}"`, true) : ""}${S.manager || (u.author_id === S.uid && !u.published_at) ? actButton("delete-update", "Delete", `data-id="${esc(u.id)}"`) : ""}</div></section>`).join("") || empty("No family updates yet."));
  },
  async food() {
    const [food, people] = await Promise.all([foodRows(), roster()]);
    const who = names(activeOnly(people));
    const open = (x) => !who.has(x.brought_by);
    const rows = [...food].sort((a, b) => open(b) - open(a));
    return `${head("Who's bringing what", addButton("add-food", "+ Add contribution"))}<section class="panel">${rows.map((x) => `<div class="row wrap"><div class="grow"><b>${esc(x.title)}</b><small>${[x.category, x.quantity, open(x) ? "Still needed" : who.get(x.brought_by)].filter(Boolean).map(esc).join(" · ")}</small></div><span class="rowbtns">${open(x) ? actButton("claim", "I'll bring it", `data-id="${esc(x.id)}"`, true) : x.brought_by === S.uid ? actButton("unclaim", "I can't", `data-id="${esc(x.id)}"`) : ""}${S.manager || x.created_by === S.uid ? removeButton("delete-food", x.id, x.title) : ""}</span></div>`).join("") || empty("Nothing on the list yet.")}</section>`;
  },
  async attendance() {
    const [rows, people] = await Promise.all([eventRows("attendance", "user_id,response,guest_count").then(ok), roster()]);
    const members = activeOnly(people);
    const answers = new Map(rows.map((r) => [r.user_id, r]));
    const mine = answers.get(S.uid);
    const going = members.map((p) => answers.get(p.user_id)).filter((r) => r?.response === "yes");
    const label = { yes: "Yes", unsure: "Unsure", no: "No" };
    const line = (p) => {
      const r = answers.get(p.user_id);
      return `<div class="row"><div class="grow"><b>${esc(p.display_name)}</b><small>${r ? label[r.response] + (r.guest_count ? ` · +${r.guest_count} guests` : "") : "No answer yet"}</small></div></div>`;
    };
    return `<section class="panel"><h3>Can you make it?</h3><p>Let your family know whether to save you a place.</p>
      <form id="rsvpform"><label for="rsvp">Your answer</label><select id="rsvp">${["yes", "unsure", "no"].map((v) => `<option value="${v}" ${(mine?.response || "unsure") === v ? "selected" : ""}>${label[v]}</option>`).join("")}</select>
      <label for="guests">Extra guests you're bringing</label><input id="guests" type="number" inputmode="numeric" min="0" max="20" value="${mine?.guest_count || 0}">
      <button type="submit" class="dark wide">Save response</button></form></section>
      <section class="panel"><h3>${going.reduce((n, r) => n + 1 + r.guest_count, 0)} coming</h3>${members.map(line).join("")}</section>`;
  },
  async wishlist() {
    const list = ok(await db.from("wishlists").select("id").eq("event_id", S.eventId).eq("owner_id", S.uid).maybeSingle());
    const items = list ? ok(await db.from("wishlist_items").select("id,title,notes,alternative,product_url,estimated_price").eq("wishlist_id", list.id).order("created_at")) : [];
    return `${head("Things I'd love", addButton("add-wish", "+ Add a wish"))}<section class="panel">${items.map((x) => wishRow(x, true)).join("") || empty("Add something to your wishlist.")}</section><p class="muted">In the app, only you and the person who draws your name in Kris Kringle can see this list.</p>`;
  },
  async members() {
    const people = await roster();
    const pending = people.filter((p) => p.status === "pending");
    const role = (p) => p.role === "funding_host" ? "Funding Host" : p.role === "delegated_admin" ? `Administrator until ${shortDate(p.admin_until)}` : "Member";
    const controls = (p) => !S.host || p.role === "funding_host" ? "" : `<div class="rowactions">${p.role === "delegated_admin"
      ? actButton("end-admin", "End admin", `data-id="${esc(p.user_id)}"`) : actButton("make-admin", "Make admin", `data-id="${esc(p.user_id)}" data-name="${esc(p.display_name)}"`)}
      ${actButton("remove", "Remove", `data-id="${esc(p.user_id)}" data-name="${esc(p.display_name)}"`)}</div>`;
    return head("Your family", S.admin ? addButton("invite", "Invite someone") : "") +
      (S.admin && pending.length ? `<section class="panel"><h3>Waiting for approval</h3>${pending.map((p) => `<div class="row wrap"><div class="grow"><b>${esc(p.display_name)}</b><small>Asked to join</small></div><span class="rowbtns">${actButton("approve", "Approve", `data-id="${esc(p.user_id)}"`, true)}${actButton("remove", "Decline", `data-id="${esc(p.user_id)}" data-name="${esc(p.display_name)}"`)}</span></div>`).join("")}</section>` : "") +
      `<div class="membergrid">${activeOnly(people).map((p) => `<div class="member"><b>${esc(p.display_name)}</b><small>${esc(role(p))}</small>${controls(p)}</div>`).join("")}</div>` +
      (S.host ? '<p><button class="smallbtn" data-act="revoke-codes">Cancel all unused invite codes</button></p>' : "");
  },
  async profile() {
    return `<section class="panel"><h3>Your details</h3><p>Signed in as ${esc(S.email)}</p><form id="profileform"><label for="p-name">Name your family sees</label><input id="p-name" required maxlength="60" value="${esc(S.name)}">
      <label for="p-phone">Mobile number (optional, only you can see it)</label><input id="p-phone" type="tel" maxlength="30" autocomplete="tel" value="${esc(S.phone)}"><button type="submit" class="dark wide">Save details</button></form></section>
      <section class="panel"><h3>Password</h3><form id="passwordform"><label for="p-password">New password</label><div class="passfield"><input id="p-password" type="password" required minlength="8" autocomplete="new-password"><button type="button" data-act="reveal" data-for="p-password">Show</button></div><button type="submit" class="dark wide">Change password</button></form></section>
      ${S.host ? "" : '<p><button class="smallbtn" data-act="leave">Leave this family</button></p>'}`;
  },
  async host() {
    if (!S.host) return empty("Only the Funding Host can open this.");
    const [info, log, people] = await Promise.all([eventInfo(),
      db.from("audit_log").select("action,actor_id,target_type,target_id,details,created_at").eq("family_id", S.familyId).order("created_at", { ascending: false }).limit(25).then(ok),
      roster()]);
    const who = names(people);
    const link = (to, label) => `<button class="smallbtn" data-page="${to}">${label}</button>`;
    return `<section class="panel"><h3>Family and Christmas ${YEAR}</h3><form id="settingsform"><label for="h-name">Family name</label><input id="h-name" required minlength="2" maxlength="80" value="${esc(S.family)}">
      <label for="h-date">Date of your celebration</label><input id="h-date" type="date" value="${esc(info.event_date?.slice(0, 10) || "")}">
      <label for="h-location">Location</label><input id="h-location" maxlength="160" value="${esc(info.location || "")}"><button type="submit" class="dark wide">Save settings</button></form></section>
      <section class="panel"><h3>Manage</h3><div class="rowactions wrap">${link("members", "Members")}${link("roles", "Organisers")}${link("kk", "Kris Kringle")}${link("budget", "Budget")}</div></section>
      ${head("Recent activity")}<section class="panel">${log.map((r) => `<div class="row"><div class="grow"><b>${esc(activity(r, who))}</b><small>${esc(shortDate(r.created_at))}</small></div></div>`).join("") || empty("Nothing recorded yet.")}</section>`;
  },
};

/* ---------- Dialogs ---------- */
function closeDialog() { $("#modal").innerHTML = ""; document.body.classList.remove("locked"); }
// The dialog stays open (and keeps what was typed) if saving fails.
function dialog({ title, body, submit = "Save", onSubmit }) {
  $("#modal").innerHTML = `<div class="modalbg"><form class="modal" role="dialog" aria-modal="true" aria-labelledby="modaltitle"><h2 id="modaltitle">${esc(title)}</h2>${body}<p class="formerror" role="alert"></p>
    <div class="modalactions"><button type="button" class="smallbtn" data-close>${onSubmit ? "Cancel" : "Done"}</button>${onSubmit ? `<button type="submit" class="smallbtn dark">${esc(submit)}</button>` : ""}</div></form></div>`;
  document.body.classList.add("locked");
  const form = $("#modal form");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    if (!onSubmit || button.disabled) return;
    button.disabled = true;
    try {
      await onSubmit((id) => form.querySelector("#" + id).value.trim(), form);
      closeDialog();
      await refresh();
    } catch (err) {
      form.querySelector(".formerror").textContent = friendly(err);
      button.disabled = false;
    }
  };
  form.querySelector("input,textarea,select,button").focus();
}
const confirmThen = (title, text, submit, onSubmit) => dialog({ title, body: `<p>${esc(text)}</p>`, submit, onSubmit });
const field = (id, label, attrs = "") => `<label for="${id}">${label}</label><input id="${id}" ${attrs}>`;
const select = (id, label, choices) => `<label for="${id}">${label}</label><select id="${id}">${choices.map(([value, text]) => `<option value="${esc(value)}">${esc(text)}</option>`).join("")}</select>`;
const deleteRow = (table, id, what) => confirmThen(`Delete this ${what}?`, "This can't be undone.", "Delete", async () => {
  const gone = ok(await db.from(table).delete().eq("id", id).select("id"));
  if (!gone.length) throw new Error("That couldn't be deleted. It may already be gone.");
});

/* ---------- Button actions ---------- */
const claim = (b, take) => busy(b, async () => {
  ok(await db.rpc("claim_contribution", { cid: b.dataset.id, claim: take }));
  await page("food");
});
const actions = {
  "add-item": () => dialog({
    title: "Add to the schedule",
    body: field("f1", "Time (optional)", 'type="time"') + field("f2", "Activity", 'required maxlength="100"') + '<label for="f3">Details</label><textarea id="f3" maxlength="500"></textarea>',
    onSubmit: async (v) => {
      if (!v("f2")) throw new Error("Add an activity name.");
      ok(await db.from("event_schedule").insert({ event_id: S.eventId, time_of_day: v("f1") || null, title: v("f2"), details: v("f3") }));
    },
  }),
  "edit-day": (b) => busy(b, async () => {
    const info = await eventInfo();
    dialog({
      title: "Date and place",
      body: field("f1", "Date of your celebration", `type="date" value="${esc(info.event_date?.slice(0, 10) || "")}"`) + field("f2", "Location", `maxlength="160" value="${esc(info.location || "")}"`),
      onSubmit: (v) => saveDay(v("f1"), v("f2")),
    });
  }),
  "add-update": () => dialog({
    title: "Share a family update",
    body: field("f1", "Heading", 'required maxlength="100"') + '<label for="f2">Message</label><textarea id="f2" required maxlength="2000"></textarea>' + (S.manager ? "" : "<p>Your Host or organiser approves updates before the family sees them.</p>"),
    submit: S.manager ? "Publish" : "Send for approval",
    onSubmit: async (v) => {
      if (!v("f1") || !v("f2")) throw new Error("Add a heading and a message.");
      ok(await db.from("announcements").insert({ event_id: S.eventId, title: v("f1"), body: v("f2"), published_at: S.manager ? new Date().toISOString() : null }));
    },
  }),
  "add-food": () => dialog({
    title: "Add a contribution",
    body: field("f1", "What is it?", 'required maxlength="100"') +
      select("f2", "Category", ["Main", "Snacks", "Dessert", "Drinks", "Equipment", "Supplies"].map((c) => [c, c])) +
      field("f4", "How much? (optional)", 'maxlength="40" placeholder="e.g. 2 bags"') +
      select("f3", "Who is bringing it?", [["me", "I am"], ["", "Still needed"]]),
    onSubmit: async (v) => {
      if (!v("f1")) throw new Error("Add an item.");
      ok(await db.from("contributions").insert({ event_id: S.eventId, title: v("f1"), category: v("f2"), quantity: v("f4") || null, brought_by: v("f3") ? S.uid : null }));
    },
  }),
  claim: (b) => claim(b, true),
  unclaim: (b) => claim(b, false),
  "add-wish": () => dialog({
    title: "Add to your wishlist",
    body: field("f1", "What would you love?", 'required maxlength="100"') + field("f2", "Notes (size, colour…)", 'maxlength="500"') +
      field("f3", "Or instead (optional)", 'maxlength="200"') + field("f4", "Link (optional)", 'inputmode="url" autocapitalize="off" maxlength="500"') +
      field("f5", "Rough price (optional)", 'inputmode="decimal" maxlength="10"'),
    onSubmit: async (v) => {
      if (!v("f1")) throw new Error("Add an item.");
      const price = v("f5") ? Number(v("f5").replace(/[$,]/g, "")) : null;
      if (price !== null && !(price >= 0 && price <= 1000000)) throw new Error("Enter the price as a number.");
      const link = v("f4") && !/^https?:\/\//i.test(v("f4")) ? "https://" + v("f4") : v("f4");
      let list = ok(await db.from("wishlists").select("id").eq("event_id", S.eventId).eq("owner_id", S.uid).maybeSingle());
      if (!list) list = ok(await db.from("wishlists").insert({ event_id: S.eventId, owner_id: S.uid }).select("id").single());
      ok(await db.from("wishlist_items").insert({ wishlist_id: list.id, title: v("f1"), notes: v("f2"), alternative: v("f3") || null, product_url: link || null, estimated_price: price }));
    },
  }),
  "delete-item": (b) => deleteRow("event_schedule", b.dataset.id, "schedule item"),
  "delete-update": (b) => deleteRow("announcements", b.dataset.id, "update"),
  "delete-food": (b) => deleteRow("contributions", b.dataset.id, "contribution"),
  "delete-wish": (b) => deleteRow("wishlist_items", b.dataset.id, "wish"),
  publish: (b) => busy(b, async () => {
    ok(await db.from("announcements").update({ published_at: new Date().toISOString() }).eq("id", b.dataset.id));
    await page("updates");
  }),
  invite: (b) => busy(b, async () => {
    const code = ok(await db.rpc("create_family_invite", { fid: S.familyId }));
    dialog({
      title: "Invitation code",
      body: `<p>Send this to one person. It works once and expires in 7 days. You'll still approve them.</p><output class="code" id="code">${esc(code)}</output><div class="rowactions">${navigator.share ? actButton("share", "Share", 'type="button"', true) : ""}${actButton("copy", "Copy code", 'type="button"')}</div>`,
    });
  }),
  copy: async () => {
    try { await navigator.clipboard.writeText($("#code").textContent); toast("Code copied."); }
    catch { toast("Press and hold the code to copy it."); }
  },
  share: async () => {
    try { await navigator.share({ text: `Join our family on Christmas Together.\n1. Open ${location.origin + location.pathname}\n2. Create an account, then choose "Join a family".\n3. Enter this code: ${$("#code").textContent}` }); }
    catch { /* closed the share sheet */ }
  },
  approve: (b) => busy(b, async () => {
    ok(await db.rpc("approve_member", { fid: S.familyId, member_id: b.dataset.id }));
    toast("Approved.");
    await page("members");
  }),
  remove: (b) => confirmThen(`Remove ${b.dataset.name}?`, "They lose access to this family. You can invite them again later.", "Remove", async () => {
    ok(await db.rpc("remove_member", { fid: S.familyId, member_id: b.dataset.id }));
  }),
  "make-admin": (b) => dialog({
    title: `Make ${b.dataset.name} an administrator?`,
    body: "<p>They can approve people, send invitations and manage the plan. They can't remove members, run draws or change money.</p>" + select("f1", "For how long?", [["7", "1 week"], ["30", "1 month"], ["90", "3 months"], ["1", "1 day"]]),
    submit: "Make administrator",
    onSubmit: async (v) => { ok(await db.rpc("set_delegated_admin", { fid: S.familyId, member_id: b.dataset.id, days: Number(v("f1")) })); },
  }),
  "end-admin": (b) => busy(b, async () => {
    ok(await db.rpc("set_delegated_admin", { fid: S.familyId, member_id: b.dataset.id, days: 0 }));
    toast("Administrator access ended.");
    await page("members");
  }),
  "revoke-codes": () => confirmThen("Cancel unused codes?", "Any code you've sent that hasn't been used will stop working.", "Cancel codes", async () => {
    ok(await db.from("family_invitations").update({ revoked_at: new Date().toISOString() }).eq("family_id", S.familyId).is("revoked_at", null));
  }),
  leave: () => dialog({
    title: "Leave this family?", body: "<p>You'll need a new invitation to come back.</p>", submit: "Leave",
    onSubmit: async () => {
      ok(await db.rpc("remove_member", { fid: S.familyId, member_id: S.uid }));
      location.replace(location.pathname);
    },
  }),
  reveal: (b) => {
    const input = $("#" + b.dataset.for);
    input.type = input.type === "password" ? "text" : "password";
    b.textContent = input.type === "password" ? "Show" : "Hide";
  },
  choose: (b) => familyStep(b.dataset.mode),
  "setup-back": () => onboarding(),
  "platform-setup": (b) => busy(b, platformSetup),
  recheck: (b) => busy(b, async () => { await route(); if (!$("#setup").classList.contains("hide")) toast("Still waiting for approval."); }),
  "cancel-request": (b) => busy(b, async () => {
    ok(await db.rpc("remove_member", { fid: S.familyId, member_id: S.uid }));
    await route();
  }),
  retry: (b) => busy(b, route),
  oauth: (b) => busy(b, async () => {
    ok(await db.auth.signInWithOAuth({ provider: b.dataset.provider, options: { redirectTo: location.origin + location.pathname } }));
  }),
  // Reload after signing out so nothing from this account stays in memory or on the page.
  logout: (b) => busy(b, async () => {
    S.leaving = true;
    if (db) ok(await db.auth.signOut());
    location.replace(location.pathname);
  }),
};

const features = createFeatures({
  S, YEAR, db: () => db, esc, ok, money, toast, busy, page, bell, dialog, confirmThen, field, select, deleteRow,
  head, addButton, actButton, removeButton, empty, wishRow, roster, activeOnly, names, shortDate,
});
Object.assign(views, features.views);
Object.assign(actions, features.actions);

/* ---------- Forms inside pages ---------- */
const forms = {
  joinform: async (form) => {
    const value = $("#familyinput").value.trim();
    if (form.dataset.mode === "create") ok(await db.rpc("create_family", { family_name: value }));
    else ok(await db.rpc("accept_family_invite", { invite_token: value }));
    await route();
  },
  rsvpform: async () => {
    ok(await db.from("attendance").upsert({ event_id: S.eventId, user_id: S.uid, response: $("#rsvp").value, guest_count: Number($("#guests").value) || 0, updated_at: new Date().toISOString() }, { onConflict: "event_id,user_id" }));
    toast("Response saved.");
    await page("attendance");
  },
  profileform: async () => {
    const name = $("#p-name").value.trim(), phone = $("#p-phone").value.trim();
    if (!name) throw new Error("Add your name.");
    ok(await db.from("profiles").update({ display_name: name, phone: phone || null }).eq("id", S.uid));
    S.name = name; S.phone = phone; identity();
    toast("Details saved.");
  },
  passwordform: async (form) => {
    ok(await db.auth.updateUser({ password: $("#p-password").value }));
    form.reset();
    toast("Password changed.");
  },
  settingsform: async () => {
    const name = $("#h-name").value.trim();
    ok(await db.from("families").update({ name }).eq("id", S.familyId));
    await saveDay($("#h-date").value, $("#h-location").value.trim());
    S.family = name; identity();
    toast("Settings saved.");
  },
};

document.addEventListener("submit", (e) => {
  const run = forms[e.target.id];
  if (!run) return;
  e.preventDefault();
  busy(e.target.querySelector('[type="submit"]'), () => run(e.target));
});
document.addEventListener("click", (e) => {
  if (e.target.classList.contains("modalbg") || e.target.closest("[data-close]")) return closeDialog();
  if (e.target.id === "backdrop") return setMenu(false);
  const b = e.target.closest("button,[data-home]");
  if (!b) return;
  if (b.hasAttribute("data-home")) { e.preventDefault(); return show("welcome"); }
  if (b.dataset.go) return auth(b.dataset.go);
  if (b.dataset.page) return page(b.dataset.page);
  if (b.id === "menu") return setMenu(!$("#sidebar").classList.contains("open"));
  if (b.id === "menuclose") return setMenu(false);
  actions[b.dataset.act]?.(b);
});
document.addEventListener("change", (e) => {
  features.changes[e.target.dataset?.change]?.(e.target);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  closeDialog();
  setMenu(false);
});
window.addEventListener("popstate", (e) => {
  if ($("#workspace").classList.contains("hide")) return;
  closeDialog();
  page(e.state?.ct || "home", { push: false });
});

/* ---------- Start ---------- */
async function boot() {
  if (!backendReady) return show("welcome");
  show("loading");
  try {
    // Loaded only when configured, so a failed download can't break the public page.
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    db = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    db.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setTimeout(() => auth("reset"), 0);
      // Signed out elsewhere, or the session ran out: clear the screen.
      if (event === "SIGNED_OUT" && S.uid && !S.leaving) location.replace(location.pathname);
    });
    if (recovering) return auth("reset");
    await route();
    if (linkError) toast(linkError);
  } catch {
    db = null;
    show("welcome");
    toast("Can't reach the family server. Check your connection and reload.");
  }
}
boot();
