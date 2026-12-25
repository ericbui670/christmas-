// Christmas Together. All shared data lives in Supabase, where Row Level Security enforces access.
// Nothing here is a security boundary: hiding a button is only a convenience.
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
const friendly = (e) => e?.message || "Something went wrong. Please try again.";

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
    const mine = ok(await db.from("family_members").select("family_id,role,status").eq("user_id", S.uid).order("joined_at"));
    const active = mine.find((m) => m.status === "active");
    const pending = mine.find((m) => m.status === "pending");
    if (active) {
      S.familyId = active.family_id;
      S.host = active.role === "funding_host";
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
    <button class="option" data-act="choose" data-mode="join"><b>Join a family</b><span>Use an invitation code from your family's Host.</span></button>`, 50);
}
function familyStep(mode) {
  const create = mode === "create";
  setupScreen("ACCOUNT SETUP · 2 OF 2", `<small>ONE LAST THING</small><h1>${create ? "Name your" : "Join your"}<br><em>family space.</em></h1>
    <p>${create ? "Choose a name your family will recognise. You will become its Funding Host." : "Enter the invitation code from your family's Host."}</p>
    <form id="joinform" data-mode="${mode}"><label for="familyinput">${create ? "Family name" : "Invitation code"}</label>
    <input id="familyinput" required minlength="2" maxlength="80" autocomplete="off" placeholder="${create ? "e.g. The Taylor Family" : "Invitation code"}">
    <div class="setup-actions"><button type="button" class="back" data-act="setup-back">Back</button><button type="submit" class="dark">Continue</button></div></form>`, 100);
  $("#familyinput").focus();
}
function waiting() {
  setupScreen("ALMOST THERE", `<small>REQUEST SENT</small><h1>Waiting for<br><em>your Host.</em></h1><p>Your family's Funding Host needs to approve you before you can see anything.</p>
    <div class="setup-actions"><button class="back" data-act="cancel-request">Cancel request</button><button class="dark" data-act="recheck">Check again</button></div>`, 100);
}

/* ---------- Workspace ---------- */
const meta = {
  home: ["YOUR FAMILY CHRISTMAS", "A Christmas together"], schedule: ["THE PLAN", "Christmas schedule"],
  updates: ["KEEP IN TOUCH", "Family updates"], food: ["AROUND THE TABLE", "Food & bringing"],
  attendance: ["WHO'S COMING", "Attendance"], kk: ["A LITTLE SURPRISE", "Kris Kringle"],
  wishlist: ["A FEW WISHES", "My wishlist"], memories: ["LITTLE MOMENTS", "Memories"],
  budget: ["THE PRACTICAL BITS", "Budget"], members: ["YOUR PEOPLE", "Family members"],
  roles: ["WHO'S ORGANISING", "Annual roles"], host: ["FAMILY ADMINISTRATION", "Host control centre"],
  profile: ["YOUR ACCOUNT", "Profile"],
};
function identity() {
  $("#familyname").innerHTML = `${esc(S.family)}<small>Family space</small>`;
  $("#familyinitial").textContent = S.family.trim()[0].toUpperCase();
  $("#username").innerHTML = `${esc(S.name)}<small>${S.host ? "Funding Host" : "Member"}</small>`;
  $("#avatar").textContent = S.name.trim()[0].toUpperCase();
}
function enter() {
  identity();
  $("#hostlink").classList.toggle("hide", !S.host);
  $("#year").textContent = YEAR;
  show("workspace");
  return page("home");
}
function setMenu(open) {
  $("#sidebar").classList.toggle("open", open);
  $("#backdrop").classList.toggle("open", open);
  $("#menu").setAttribute("aria-expanded", String(open));
}
let renderCount = 0;
async function page(name) {
  S.page = meta[name] ? name : "home";
  const mine = ++renderCount;
  $("#kicker").textContent = meta[S.page][0];
  $("#title").textContent = meta[S.page][1];
  $$("[data-page]").forEach((x) => x.classList.toggle("selected", x.dataset.page === S.page));
  setMenu(false);
  const content = $("#content");
  content.innerHTML = '<div class="empty">Loading…</div>';
  try {
    const html = await views[S.page]();
    if (mine === renderCount) content.innerHTML = html;
  } catch (err) {
    if (mine === renderCount) content.innerHTML = `<div class="empty">${esc(friendly(err))}<br><button class="smallbtn" data-page="${S.page}">Try again</button></div>`;
  }
}

/* ---------- Data ---------- */
const roster = async () => ok(await db.rpc("family_roster", { fid: S.familyId }));
const names = (people) => new Map(people.map((p) => [p.user_id, p.display_name]));
const eventRows = (table, columns) => db.from(table).select(columns).eq("event_id", S.eventId);
const scheduleRows = async () => ok(await eventRows("event_schedule", "id,time_of_day,title,details").order("time_of_day", { nullsFirst: false }));
const updateRows = async () => ok(await eventRows("announcements", "id,title,body,author_id,published_at").order("created_at", { ascending: false }));
const foodRows = async () => ok(await eventRows("contributions", "id,title,category,brought_by,created_by").order("created_at"));
const eventInfo = async () => ok(await db.from("annual_events").select("event_date,location").eq("id", S.eventId).single());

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

/* ---------- Pages ---------- */
const head = (title, button = "") => `<div class="sectionhead"><h3>${title}</h3>${button}</div>`;
const addButton = (act, label) => `<button class="smallbtn dark" data-act="${act}">${label}</button>`;
const removeButton = (act, id, label) => `<button class="back remove" data-act="${act}" data-id="${esc(id)}" aria-label="Remove ${esc(label)}">×</button>`;
const empty = (text) => `<div class="empty">${text}</div>`;
const notBuilt = (title, text) => `<section class="panel"><h3>${title}</h3><p>${text}</p><div class="notice">Not built yet.</div></section>`;
const scheduleRow = (e, canRemove) => `<div class="row"><span class="time">${esc(timeLabel(e.time_of_day))}</span><div class="grow"><b>${esc(e.title)}</b><small>${esc(e.details)}</small></div>${canRemove ? removeButton("delete-item", e.id, e.title) : ""}</div>`;

const views = {
  async home() {
    const [items, people, food, updates, info] = await Promise.all([scheduleRows(), roster(), foodRows(), updateRows(), eventInfo()]);
    const day = info.event_date?.slice(0, 10) || `${YEAR}-12-25`;
    const days = daysUntil(day);
    const countdown = days > 0 ? days : days === 0 ? "Today" : "Done";
    const news = updates.filter((u) => u.published_at).slice(0, 2);
    return `<section class="hero"><div><small>CHRISTMAS ${YEAR}</small><h2>It's the little things<br>we do <em>together.</em></h2><p>${esc(dayLabel(day))}${info.location ? " · " + esc(info.location) : ""}</p></div></section>
      ${head("The day, at a glance", '<button class="smallbtn" data-page="schedule">Full schedule →</button>')}
      <div class="columns"><section class="panel"><h3>Coming up</h3>${items.slice(0, 3).map((e) => scheduleRow(e, false)).join("") || empty("Nothing planned just yet.")}</section>
      <section class="panel"><h3>At a glance</h3><div class="stats"><div class="stat"><strong>${people.filter((p) => p.status === "active").length}</strong><span>Members</span></div><div class="stat"><strong>${food.length}</strong><span>Contributions</span></div><div class="stat"><strong>${countdown}</strong><span>${days > 0 ? "Days to go" : "Countdown"}</span></div></div></section></div>
      ${head("From the family", '<button class="smallbtn" data-page="updates">See all →</button>')}
      <section class="panel">${news.map((u) => `<div class="row"><div><b>${esc(u.title)}</b><small>${esc(u.body)}</small></div></div>`).join("") || empty("No family updates yet.")}</section>`;
  },
  async schedule() {
    const items = await scheduleRows();
    return `${head("The plan for the day", S.host ? addButton("add-item", "+ Add an item") : "")}<section class="panel">${items.map((e) => scheduleRow(e, S.host)).join("") || empty("Nothing planned just yet.")}</section>`;
  },
  async updates() {
    const [updates, people] = await Promise.all([updateRows(), roster()]);
    const who = names(people);
    return head("What's happening", addButton("add-update", "+ Write an update")) +
      (updates.map((u) => `<section class="panel">${u.published_at ? "" : '<span class="badge">Waiting for Host approval</span>'}<b>${esc(u.title)}</b><p>${esc(u.body)}</p><small>${esc(who.get(u.author_id) || "Former member")}</small>
        <div class="rowactions">${S.host && !u.published_at ? `<button class="smallbtn dark" data-act="publish" data-id="${esc(u.id)}">Approve</button>` : ""}${S.host || (u.author_id === S.uid && !u.published_at) ? `<button class="smallbtn" data-act="delete-update" data-id="${esc(u.id)}">Delete</button>` : ""}</div></section>`).join("") || empty("No family updates yet."));
  },
  async food() {
    const [food, people] = await Promise.all([foodRows(), roster()]);
    const who = names(people);
    return `${head("Who's bringing what", addButton("add-food", "+ Add contribution"))}<section class="panel">${food.map((x) => `<div class="row"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.category)} · ${x.brought_by ? esc(who.get(x.brought_by) || "Former member") : "Still needed"}</small></div>${S.host || x.created_by === S.uid ? removeButton("delete-food", x.id, x.title) : ""}</div>`).join("") || empty("Nothing on the list yet.")}</section>`;
  },
  async attendance() {
    const [rows, people] = await Promise.all([eventRows("attendance", "user_id,response,guest_count").then(ok), roster()]);
    const who = names(people);
    const mine = rows.find((r) => r.user_id === S.uid);
    const going = rows.filter((r) => r.response === "yes" && who.has(r.user_id));
    const label = { yes: "Yes", unsure: "Unsure", no: "No" };
    return `<section class="panel"><h3>Can you make it?</h3><p>Let your family know whether to save you a place.</p>
      <form id="rsvpform"><label for="rsvp">Your answer</label><select id="rsvp">${["yes", "unsure", "no"].map((v) => `<option value="${v}" ${(mine?.response || "unsure") === v ? "selected" : ""}>${label[v]}</option>`).join("")}</select>
      <label for="guests">Extra guests you're bringing</label><input id="guests" type="number" inputmode="numeric" min="0" max="20" value="${mine?.guest_count || 0}">
      <button type="submit" class="dark wide">Save response</button></form></section>
      <section class="panel"><h3>${going.reduce((n, r) => n + 1 + r.guest_count, 0)} coming</h3>${rows.filter((r) => who.has(r.user_id)).map((r) => `<div class="row"><div class="grow"><b>${esc(who.get(r.user_id))}</b><small>${label[r.response]}${r.guest_count ? ` · +${r.guest_count} guests` : ""}</small></div></div>`).join("") || empty("No answers yet.")}</section>`;
  },
  async wishlist() {
    const list = ok(await db.from("wishlists").select("id").eq("event_id", S.eventId).eq("owner_id", S.uid).maybeSingle());
    const items = list ? ok(await db.from("wishlist_items").select("id,title,notes").eq("wishlist_id", list.id).order("created_at")) : [];
    return `${head("Things I'd love", addButton("add-wish", "+ Add a wish"))}<section class="panel">${items.map((x) => `<div class="row"><div class="grow"><b>${esc(x.title)}</b><small>${esc(x.notes)}</small></div>${removeButton("delete-wish", x.id, x.title)}</div>`).join("") || empty("Add something to your wishlist.")}</section><p class="muted">Only you can see your wishlist for now. Sharing it with your gift buyer arrives with Kris Kringle.</p>`;
  },
  async members() {
    const people = await roster();
    const pending = people.filter((p) => p.status === "pending");
    return head("Your family", S.host ? addButton("invite", "Invite someone") : "") +
      (pending.length ? `<section class="panel"><h3>Waiting for approval</h3>${pending.map((p) => `<div class="row"><div class="grow"><b>${esc(p.display_name)}</b><small>Asked to join</small></div><button class="smallbtn dark" data-act="approve" data-id="${esc(p.user_id)}">Approve</button><button class="smallbtn" data-act="remove" data-id="${esc(p.user_id)}" data-name="${esc(p.display_name)}">Decline</button></div>`).join("")}</section>` : "") +
      `<div class="membergrid">${people.filter((p) => p.status === "active").map((p) => `<div class="member"><b>${esc(p.display_name)}</b><small>${p.role === "funding_host" ? "Funding Host" : "Member"}</small>${S.host && p.role !== "funding_host" ? `<button class="smallbtn" data-act="remove" data-id="${esc(p.user_id)}" data-name="${esc(p.display_name)}">Remove</button>` : ""}</div>`).join("")}</div>` +
      (S.host ? '<p><button class="smallbtn" data-act="revoke-codes">Cancel all unused invite codes</button></p>' : "");
  },
  async profile() {
    return `<section class="panel"><h3>Your details</h3><p>Signed in as ${esc(S.email)}</p><form id="profileform"><label for="p-name">Name your family sees</label><input id="p-name" required maxlength="60" value="${esc(S.name)}">
      <label for="p-phone">Mobile number (optional, only you can see it)</label><input id="p-phone" type="tel" maxlength="30" autocomplete="tel" value="${esc(S.phone)}"><button type="submit" class="dark wide">Save details</button></form></section>
      <section class="panel"><h3>Password</h3><form id="passwordform"><label for="p-password">New password</label><input id="p-password" type="password" required minlength="8" autocomplete="new-password"><button type="submit" class="dark wide">Change password</button></form></section>
      ${S.host ? "" : '<p><button class="smallbtn" data-act="leave">Leave this family</button></p>'}`;
  },
  async host() {
    if (!S.host) return empty("Only the Funding Host can open this.");
    const info = await eventInfo();
    return `<section class="panel"><h3>Family and Christmas ${YEAR}</h3><form id="settingsform"><label for="h-name">Family name</label><input id="h-name" required minlength="2" maxlength="80" value="${esc(S.family)}">
      <label for="h-date">Date of your celebration</label><input id="h-date" type="date" value="${esc(info.event_date?.slice(0, 10) || "")}">
      <label for="h-location">Location</label><input id="h-location" maxlength="160" value="${esc(info.location || "")}"><button type="submit" class="dark wide">Save settings</button></form></section>
      <section class="panel"><h3>People</h3><p>Invite, approve and remove family members.</p><button class="smallbtn" data-page="members">Manage members</button></section>`;
  },
  kk: async () => notBuilt("Kris Kringle", "A private gift draw, run on the server so nobody can peek."),
  memories: async () => notBuilt("Memories", "A private family gallery, one album for each year."),
  budget: async () => notBuilt("Budget", "Contributions and expenses for each Christmas."),
  roles: async () => notBuilt("Organiser and assistant", "A fair yearly draw: this year's assistant becomes next year's organiser."),
};

/* ---------- Dialogs ---------- */
function closeDialog() { $("#modal").innerHTML = ""; }
// The dialog stays open (and keeps what was typed) if saving fails.
function dialog({ title, body, submit = "Save", onSubmit }) {
  $("#modal").innerHTML = `<div class="modalbg"><form class="modal" role="dialog" aria-modal="true" aria-labelledby="modaltitle"><h2 id="modaltitle">${esc(title)}</h2>${body}<p class="formerror" role="alert"></p>
    <div class="modalactions"><button type="button" class="smallbtn" data-close>${onSubmit ? "Cancel" : "Done"}</button>${onSubmit ? `<button type="submit" class="smallbtn dark">${esc(submit)}</button>` : ""}</div></form></div>`;
  const form = $("#modal form");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    if (!onSubmit || button.disabled) return;
    button.disabled = true;
    try {
      await onSubmit((id) => form.querySelector("#" + id).value.trim());
      closeDialog();
      await page(S.page);
    } catch (err) {
      form.querySelector(".formerror").textContent = friendly(err);
      button.disabled = false;
    }
  };
  form.querySelector("input,textarea,select,button").focus();
}
const confirmThen = (title, text, submit, onSubmit) => dialog({ title, body: `<p>${esc(text)}</p>`, submit, onSubmit });
const field = (id, label, attrs = "") => `<label for="${id}">${label}</label><input id="${id}" ${attrs}>`;
const deleteRow = (table, id, what) => confirmThen(`Delete this ${what}?`, "This can't be undone.", "Delete", async () => {
  const gone = ok(await db.from(table).delete().eq("id", id).select("id"));
  if (!gone.length) throw new Error("That couldn't be deleted. It may already be gone.");
});

/* ---------- Button actions ---------- */
const actions = {
  "add-item": () => dialog({
    title: "Add to the schedule",
    body: field("f1", "Time (optional)", 'type="time"') + field("f2", "Activity", 'required maxlength="100"') + '<label for="f3">Details</label><textarea id="f3" maxlength="500"></textarea>',
    onSubmit: async (v) => {
      if (!v("f2")) throw new Error("Add an activity name.");
      ok(await db.from("event_schedule").insert({ event_id: S.eventId, time_of_day: v("f1") || null, title: v("f2"), details: v("f3") }));
    },
  }),
  "add-update": () => dialog({
    title: "Share a family update",
    body: field("f1", "Heading", 'required maxlength="100"') + '<label for="f2">Message</label><textarea id="f2" required maxlength="2000"></textarea>' + (S.host ? "" : "<p>Your Host approves updates before the family sees them.</p>"),
    submit: S.host ? "Publish" : "Send to Host",
    onSubmit: async (v) => {
      if (!v("f1") || !v("f2")) throw new Error("Add a heading and a message.");
      ok(await db.from("announcements").insert({ event_id: S.eventId, title: v("f1"), body: v("f2"), published_at: S.host ? new Date().toISOString() : null }));
    },
  }),
  "add-food": () => dialog({
    title: "Add a contribution",
    body: field("f1", "What is it?", 'required maxlength="100"') +
      `<label for="f2">Category</label><select id="f2">${["Main", "Snacks", "Dessert", "Drinks", "Equipment", "Supplies"].map((c) => `<option>${c}</option>`).join("")}</select>` +
      '<label for="f3">Who is bringing it?</label><select id="f3"><option value="me">I am</option><option value="">Still needed</option></select>',
    onSubmit: async (v) => {
      if (!v("f1")) throw new Error("Add an item.");
      ok(await db.from("contributions").insert({ event_id: S.eventId, title: v("f1"), category: v("f2"), brought_by: v("f3") ? S.uid : null }));
    },
  }),
  "add-wish": () => dialog({
    title: "Add to your wishlist",
    body: field("f1", "What would you love?", 'required maxlength="100"') + field("f2", "Notes or link", 'maxlength="500"'),
    onSubmit: async (v) => {
      if (!v("f1")) throw new Error("Add an item.");
      let list = ok(await db.from("wishlists").select("id").eq("event_id", S.eventId).eq("owner_id", S.uid).maybeSingle());
      if (!list) list = ok(await db.from("wishlists").insert({ event_id: S.eventId, owner_id: S.uid }).select("id").single());
      ok(await db.from("wishlist_items").insert({ wishlist_id: list.id, title: v("f1"), notes: v("f2") }));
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
      body: `<p>Send this to one person. It works once and expires in 7 days. You'll still approve them.</p><output class="code" id="code">${esc(code)}</output><button type="button" class="smallbtn" data-act="copy">Copy code</button>`,
    });
  }),
  copy: async () => {
    try { await navigator.clipboard.writeText($("#code").textContent); toast("Code copied."); }
    catch { toast("Press and hold the code to copy it."); }
  },
  approve: (b) => busy(b, async () => {
    ok(await db.rpc("approve_member", { fid: S.familyId, member_id: b.dataset.id }));
    toast("Approved.");
    await page("members");
  }),
  remove: (b) => confirmThen(`Remove ${b.dataset.name}?`, "They lose access to this family. You can invite them again later.", "Remove", async () => {
    ok(await db.rpc("remove_member", { fid: S.familyId, member_id: b.dataset.id }));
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
  choose: (b) => familyStep(b.dataset.mode),
  "setup-back": () => onboarding(),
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
    if (db) ok(await db.auth.signOut());
    location.replace(location.pathname);
  }),
};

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
    const name = $("#h-name").value.trim(), date = $("#h-date").value, place = $("#h-location").value.trim();
    ok(await db.from("families").update({ name }).eq("id", S.familyId));
    // Noon UTC keeps the chosen calendar day when the value is read back.
    ok(await db.from("annual_events").update({ event_date: date ? date + "T12:00:00Z" : null, location: place || null }).eq("id", S.eventId));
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
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  closeDialog();
  setMenu(false);
});

/* ---------- Start ---------- */
async function boot() {
  if (!backendReady) return show("welcome");
  show("loading");
  try {
    // Loaded only when configured, so a failed download can't break the public page.
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    db = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    db.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") setTimeout(() => auth("reset"), 0); });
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
