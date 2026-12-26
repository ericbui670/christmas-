// Annual roles, Kris Kringle, budget, photos, notifications and platform administration.
// As in app.js, hiding a button is only a convenience. The database decides what is allowed.
export default function createFeatures(app) {
  const { S, YEAR, esc, ok, money, toast, busy, page, bell, dialog, confirmThen, field, select, deleteRow,
    head, addButton, actButton, removeButton, empty, wishRow, roster, activeOnly, names, shortDate } = app;
  const db = () => app.db();
  const rpc = async (name, args) => ok(await db().rpc(name, args));
  const people = (list) => list.map((p) => [p.user_id, p.display_name]);
  const forYear = (table, columns) => db().from(table).select(columns).eq("event_id", S.eventId);
  const line = (label, value) => `<div class="row"><span class="time">${label}</span><div class="grow"><b>${esc(value)}</b></div></div>`;
  function cents(text) {
    const amount = Number(String(text).replace(/[$,\s]/g, ""));
    if (!(amount >= 0.01 && amount <= 1000000)) throw new Error("Enter an amount like 25 or 25.50.");
    return Math.round(amount * 100);
  }

  /* ---------- Organiser and assistant ---------- */
  async function roles() {
    const [history, everyone] = await Promise.all([rpc("role_history", { fid: S.familyId }), roster()]);
    const latest = history[0]?.event_year ?? 0;
    const card = (year) => {
      const r = history.find((h) => h.event_year === year);
      const buttons = !S.host ? "" : `<div class="rowactions">${!r && latest < year ? actButton("draw", `Draw ${year}`, `data-year="${year}"`, true) : ""}${actButton("set-roles", r ? "Change" : "Choose by hand", `data-year="${year}"`)}</div>`;
      return `<section class="panel"><h3>Christmas ${year}</h3>${r ? line("Organiser", r.organiser_name) + line("Assistant", r.assistant_name) + (r.overridden ? '<span class="badge">Chosen by the Host</span>' : "") : "<p>Not drawn yet.</p>"}${buttons}</section>`;
    };
    const inDraw = !S.host ? "" : head("Who is in the draw") + `<section class="panel">${activeOnly(everyone).map((p) => `<div class="row"><div class="grow"><b>${esc(p.display_name)}</b></div>${actButton("eligible", p.draw_eligible ? "In" : "Left out", `data-id="${esc(p.user_id)}" data-on="${p.draw_eligible ? 1 : ""}" aria-pressed="${p.draw_eligible}"`, p.draw_eligible)}</div>`).join("")}</section>`;
    const past = history.filter((h) => h.event_year < YEAR);
    return card(YEAR) + card(YEAR + 1) +
      '<p class="notice">Each year\'s assistant becomes the next organiser. The last organiser doesn\'t go again straight away, and the new assistant is drawn at random.</p>' +
      inDraw + (past.length ? head("Past years") + `<section class="panel">${past.map((h) => line(h.event_year, `${h.organiser_name} with ${h.assistant_name}`)).join("")}</section>` : "");
  }

  /* ---------- Kris Kringle ---------- */
  async function kk() {
    const [exchange, everyone] = await Promise.all([forYear("gift_exchanges", "budget,drawn_at").maybeSingle().then(ok), roster()]);
    if (!exchange) return `<section class="panel"><h3>Kris Kringle ${YEAR}</h3><p>Everyone buys one present for one person, and only the buyer knows who.</p>${S.host ? actButton("kk-budget", "Start Kris Kringle", "", true) : "<p>Your Host hasn't started it yet.</p>"}</section>`;
    const joined = ok(await forYear("gift_participants", "user_id")).map((p) => p.user_id);
    const members = activeOnly(everyone);
    const who = names(members);
    const label = (id) => who.get(id) || "Former member";
    const budget = exchange.budget == null ? "No budget set." : `Suggested budget: ${money(exchange.budget * 100)}.`;
    return exchange.drawn_at ? kkDrawn(joined, who, label, budget) : kkSetup(joined, members, label, budget);
  }
  async function kkSetup(joined, members, label, budget) {
    const intro = `<section class="panel"><h3>Names not drawn yet</h3><p>${esc(budget)} Add ideas to your wishlist so your buyer has something to go on.</p><div class="rowactions">${S.host ? actButton("kk-budget", "Change budget") : ""}<button class="smallbtn" data-page="wishlist">My wishlist</button></div></section>`;
    if (!S.host) return intro + head("Taking part") + `<section class="panel">${joined.map((id) => `<div class="row"><div class="grow"><b>${esc(label(id))}</b></div></div>`).join("") || empty("Nobody yet.")}</section>`;
    const pairs = ok(await forYear("gift_exclusions", "first_id,second_id"));
    return intro + head(`Taking part (${joined.filter((id) => members.some((p) => p.user_id === id)).length})`) +
      `<section class="panel">${members.map((p) => { const on = joined.includes(p.user_id); return `<div class="row"><div class="grow"><b>${esc(p.display_name)}</b></div>${actButton("kk-toggle", on ? "In" : "Out", `data-id="${esc(p.user_id)}" data-on="${on ? 1 : ""}" aria-pressed="${on}"`, on)}</div>`; }).join("")}</section>` +
      head("Can't draw each other", actButton("kk-pair", "+ Add a pair")) +
      `<section class="panel">${pairs.map((x) => `<div class="row"><div class="grow"><b>${esc(label(x.first_id))} and ${esc(label(x.second_id))}</b></div><button class="back remove" data-act="kk-unpair" data-a="${esc(x.first_id)}" data-b="${esc(x.second_id)}" aria-label="Remove this pair">×</button></div>`).join("") || empty("No exclusions. Add couples here if they shouldn't draw each other.")}</section>` +
      actButton("kk-draw", "Draw names", "", true);
  }
  async function kkDrawn(joined, who, label, budget) {
    const mine = ok(await forYear("gift_assignments", "receiver_id,status").maybeSingle());
    let card;
    if (!mine) card = `<section class="panel"><h3>Names are drawn</h3><p>You're not in this year's draw.</p></section>`;
    else if (!S.revealed) card = `<section class="panel"><h3>Your name is ready</h3><p>Make sure no one is looking over your shoulder.</p>${actButton("kk-reveal", "Show who I'm buying for", "", true)}</section>`;
    else {
      const list = ok(await db().from("wishlists").select("id").eq("event_id", S.eventId).eq("owner_id", mine.receiver_id).maybeSingle());
      const items = list ? ok(await db().from("wishlist_items").select("id,title,notes,alternative,product_url,estimated_price").eq("wishlist_id", list.id).order("created_at")) : [];
      card = `<section class="panel"><small class="eyebrow">YOU'RE BUYING FOR</small><h3 class="big">${esc(label(mine.receiver_id))}</h3><p>${esc(budget)}</p>
        <label for="giftstatus">Your present</label><select id="giftstatus" data-change="gift-status">${[["todo", "Still to buy"], ["bought", "Bought"], ["delivered", "Given"]].map(([v, t]) => `<option value="${v}" ${mine.status === v ? "selected" : ""}>${t}</option>`).join("")}</select></section>
        ${head("Their wishlist")}<section class="panel">${items.map((x) => wishRow(x, false)).join("") || empty("Nothing on their wishlist yet.")}</section>`;
    }
    if (!S.host) return card;
    const [progress] = await rpc("gift_progress", { eid: S.eventId });
    const gone = joined.some((id) => !who.has(id));
    return card + head("Host view") + `<section class="panel">${gone ? '<p class="formerror">Someone in this draw has left the family. Reset and draw again.</p>' : ""}
      <p>${progress.bought} of ${progress.total} presents bought, ${progress.delivered} given. You can't see who is buying for whom.</p>${actButton("kk-reset", "Reset the draw")}</section>`;
  }

  /* ---------- Budget ---------- */
  async function budget() {
    const [history, entries, everyone] = await Promise.all([
      rpc("budget_history", { fid: S.familyId }),
      forYear("money_entries", "id,kind,title,amount_cents,member_id,paid").order("created_at").then(ok),
      roster()]);
    const who = names(everyone);
    const total = history.find((h) => h.event_year === YEAR) || { received: 0, pledged: 0, spent: 0, owing: 0 };
    const stat = (label, value) => `<div class="stat"><strong>${money(value)}</strong><span>${label}</span></div>`;
    const row = (x) => {
      const state = x.paid ? "Paid" : x.kind === "contribution" ? "Not received" : "Not paid";
      const detail = [x.kind === "contribution" && (who.get(x.member_id) || "Family"), state].filter(Boolean).join(" · ");
      return `<div class="row wrap"><div class="grow"><b>${esc(x.title)} · ${money(x.amount_cents)}</b><small>${esc(detail)}</small></div><span class="rowbtns">${S.host ? actButton("money-paid", x.paid ? "Mark unpaid" : "Mark paid", `data-id="${esc(x.id)}" data-paid="${x.paid ? 1 : ""}"`) + removeButton("money-delete", x.id, x.title) : ""}</span></div>`;
    };
    const section = (title, kind, button, none) => head(title, S.host ? actButton("money-add", button, `data-kind="${kind}"`, true) : "") +
      `<section class="panel">${entries.filter((x) => x.kind === kind).map(row).join("") || empty(none)}</section>`;
    const past = history.filter((h) => h.event_year !== YEAR);
    return `<section class="panel"><h3>Christmas ${YEAR}</h3><div class="stats money">${stat("Received", total.received)}${stat("Spent", total.spent)}${stat("Left over", total.received - total.spent)}</div>
        <p>Still to come in: ${money(total.pledged)} · Still to pay: ${money(total.owing)}</p></section>` +
      section(S.host ? "Money in" : "Your contributions", "contribution", "+ Money in", "Nothing recorded yet.") +
      section("Expenses", "expense", "+ Expense", "No expenses recorded yet.") +
      (past.length ? head("Other years") + `<section class="panel">${past.map((h) => line(h.event_year, `${money(h.received)} received · ${money(h.spent)} spent`)).join("")}</section>` : "");
  }

  /* ---------- Photos ---------- */
  const bucket = () => db().storage.from("memories");
  async function memories() {
    const photos = await rpc("family_photos", { fid: S.familyId });
    const links = photos.length ? ok(await bucket().createSignedUrls(photos.map((p) => p.path), 3600)) : [];
    const url = new Map(links.map((l) => [l.path, l.signedUrl]));
    S.photos = new Map(photos.map((p) => [p.id, { ...p, url: url.get(p.path) }]));
    const years = [...new Set(photos.map((p) => p.event_year))];
    return head("Family album", addButton("photo-add", "+ Add photos")) +
      (years.map((year) => `<h4 class="albumyear">${year}</h4><div class="photos">${photos.filter((p) => p.event_year === year).map((p) => `<button class="photo" data-act="photo-open" data-id="${esc(p.id)}"><img src="${esc(url.get(p.path) || "")}" loading="lazy" alt="${esc(p.caption || "Family photo")}"></button>`).join("")}</div>`).join("") || empty("No photos yet. Add the first one.")) +
      '<p class="muted">Only your family can open these. Photos are resized before upload, which also removes their location data.</p>';
  }
  // Re-draws the picture at a sensible size. The new file carries none of the camera's hidden data.
  async function shrink(file) {
    const source = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = source;
      await image.decode();
      const scale = Math.min(1, 2000 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.naturalWidth * scale);
      canvas.height = Math.round(image.naturalHeight * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
      if (!blob) throw new Error("no image");
      return blob;
    } catch {
      throw new Error(`Couldn't read ${file.name}. Try a JPG or PNG photo.`);
    } finally {
      URL.revokeObjectURL(source);
    }
  }
  async function upload(files, caption) {
    for (const [index, file] of files.entries()) {
      const unique = crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
      const path = `${S.familyId}/${S.eventId}/${unique}.jpg`;
      const picture = await shrink(file);
      toast(`Adding photo ${index + 1} of ${files.length}…`);
      ok(await bucket().upload(path, picture, { contentType: "image/jpeg" }));
      const { error } = await db().from("photos").insert({ event_id: S.eventId, path, caption: caption || null });
      if (error) { await bucket().remove([path]); throw error; }
    }
    toast("Added.");
  }

  /* ---------- Notifications ---------- */
  async function notices() {
    const rows = ok(await db().from("notifications").select("id,title,page,created_at,read_at").eq("family_id", S.familyId).order("created_at", { ascending: false }).limit(50));
    const unread = rows.filter((r) => !r.read_at).map((r) => r.id);
    if (unread.length) {
      ok(await db().from("notifications").update({ read_at: new Date().toISOString() }).in("id", unread));
      bell(0);
    }
    return `<section class="panel">${rows.map((r) => `<button class="row noticerow" data-page="${esc(r.page)}"><span class="grow"><b>${esc(r.title)}</b><small>${esc(shortDate(r.created_at))}</small></span>${r.read_at ? "" : '<span class="badge">New</span>'}</button>`).join("") || empty("Nothing yet. Updates, draws and join requests show up here.")}</section>`;
  }

  /* ---------- Platform Owner ---------- */
  async function platform() {
    if (!S.platformOwner) return empty("Only the Platform Owner can open this.");
    const families = await rpc("platform_families");
    return `<section class="panel">${families.map((f) => `<div class="row wrap"><div class="grow"><b>${esc(f.name)}</b><small>Host: ${esc(f.host_name)} · ${f.members} members</small></div>${actButton("change-host", "Change Host", `data-id="${esc(f.family_id)}" data-name="${esc(f.name)}"`)}</div>`).join("") || empty("No families yet.")}</section>
      <p class="muted">You can reassign a Funding Host, which is recorded. You can't read a family's content.</p>`;
  }

  /* ---------- Actions ---------- */
  const actions = {
    draw: (b) => confirmThen(`Draw ${b.dataset.year}?`, "The organiser and assistant are chosen on the server, saved, and everyone is told.", "Draw now", async () => {
      await rpc("run_organiser_draw", { fid: S.familyId, yr: Number(b.dataset.year) });
    }),
    "set-roles": (b) => busy(b, async () => {
      const list = people(activeOnly(await roster()));
      dialog({
        title: `Choose for ${b.dataset.year}`,
        body: select("f1", "Organiser", list) + select("f2", "Assistant", [...list.slice(1), ...list.slice(0, 1)]) + field("f3", "Reason (kept in the family's records)", 'required maxlength="200"'),
        onSubmit: async (v) => { await rpc("set_organisers", { fid: S.familyId, yr: Number(b.dataset.year), organiser: v("f1"), assistant: v("f2"), reason: v("f3") }); },
      });
    }),
    eligible: (b) => busy(b, async () => {
      await rpc("set_draw_eligible", { fid: S.familyId, member_id: b.dataset.id, eligible: !b.dataset.on });
      await page("roles");
    }),

    "kk-budget": (b) => busy(b, async () => {
      const current = ok(await forYear("gift_exchanges", "budget").maybeSingle());
      dialog({
        title: current ? "Change the budget" : "Start Kris Kringle",
        body: field("f1", "Suggested budget in dollars (optional)", `inputmode="decimal" maxlength="8" value="${esc(current?.budget ?? "")}"`),
        submit: current ? "Save" : "Start",
        onSubmit: async (v) => { await rpc("save_gift_exchange", { fid: S.familyId, yr: YEAR, budget: v("f1") ? cents(v("f1")) / 100 : null }); },
      });
    }),
    "kk-toggle": (b) => busy(b, async () => {
      await rpc("set_gift_participant", { eid: S.eventId, member_id: b.dataset.id, joining: !b.dataset.on });
      await page("kk");
    }),
    "kk-pair": (b) => busy(b, async () => {
      const joined = ok(await forYear("gift_participants", "user_id")).map((p) => p.user_id);
      const list = people(activeOnly(await roster()).filter((p) => joined.includes(p.user_id)));
      if (list.length < 2) return toast("Add at least two people first.");
      dialog({
        title: "Can't draw each other",
        body: select("f1", "First person", list) + select("f2", "Second person", [...list.slice(1), ...list.slice(0, 1)]),
        onSubmit: async (v) => { await rpc("set_gift_exclusion", { eid: S.eventId, one: v("f1"), two: v("f2"), excluded: true }); },
      });
    }),
    "kk-unpair": (b) => busy(b, async () => {
      await rpc("set_gift_exclusion", { eid: S.eventId, one: b.dataset.a, two: b.dataset.b, excluded: false });
      await page("kk");
    }),
    "kk-draw": () => confirmThen("Draw the names?", "Each person privately gets one name. Check who is taking part first.", "Draw names", async () => {
      await rpc("run_gift_draw", { eid: S.eventId });
    }),
    "kk-reset": () => confirmThen("Reset the draw?", "Everyone's name is thrown away, including what they've marked as bought. You'd need to draw again.", "Reset", async () => {
      await rpc("reset_gift_draw", { eid: S.eventId });
    }),
    "kk-reveal": (b) => busy(b, async () => { S.revealed = true; await page("kk"); }),

    "money-add": (b) => busy(b, async () => {
      const incoming = b.dataset.kind === "contribution";
      const list = incoming ? [["", "Not from one person"], ...people(activeOnly(await roster()))] : [];
      dialog({
        title: incoming ? "Money in" : "Add an expense",
        body: field("f1", "What is it for?", `required maxlength="100" ${incoming ? 'value="Family share"' : ""}`) + field("f2", "Amount in dollars", 'required inputmode="decimal" maxlength="12"') +
          (incoming ? select("f3", "From", list) : "") + select("f4", "Paid?", [["", incoming ? "Not yet received" : "Not yet paid"], ["1", incoming ? "Received" : "Paid"]]),
        onSubmit: async (v) => {
          if (!v("f1")) throw new Error("Say what it is for.");
          ok(await db().from("money_entries").insert({ event_id: S.eventId, kind: b.dataset.kind, title: v("f1"), amount_cents: cents(v("f2")), member_id: incoming ? v("f3") || null : null, paid: Boolean(v("f4")) }));
        },
      });
    }),
    "money-paid": (b) => busy(b, async () => {
      ok(await db().from("money_entries").update({ paid: !b.dataset.paid }).eq("id", b.dataset.id));
      await page("budget");
    }),
    "money-delete": (b) => deleteRow("money_entries", b.dataset.id, "money record"),

    "photo-add": () => dialog({
      title: "Add photos",
      body: field("f1", "Choose up to 10 photos", 'type="file" accept="image/*" multiple required') + field("f2", "Caption (optional)", 'maxlength="200"'),
      submit: "Add",
      onSubmit: async (v, form) => {
        const files = [...form.querySelector("#f1").files];
        if (!files.length) throw new Error("Choose a photo.");
        if (files.length > 10) throw new Error("Add 10 photos at a time.");
        await upload(files, v("f2"));
      },
    }),
    "photo-open": (b) => {
      const p = S.photos?.get(b.dataset.id);
      if (!p) return;
      const mine = p.uploaded_by === S.uid || S.host;
      dialog({
        title: p.caption || `Christmas ${p.event_year}`,
        body: `<img class="bigphoto" src="${esc(p.url)}" alt="${esc(p.caption || "Family photo")}">${mine ? `<div class="rowactions">${actButton("photo-caption", "Edit caption", `type="button" data-id="${esc(p.id)}"`)}${actButton("photo-delete", "Delete", `type="button" data-id="${esc(p.id)}"`)}</div>` : ""}`,
      });
    },
    "photo-caption": (b) => {
      const p = S.photos.get(b.dataset.id);
      dialog({
        title: "Caption", body: field("f1", "Caption", `maxlength="200" value="${esc(p.caption || "")}"`),
        onSubmit: async (v) => { ok(await db().from("photos").update({ caption: v("f1") || null }).eq("id", p.id)); },
      });
    },
    "photo-delete": (b) => {
      const p = S.photos.get(b.dataset.id);
      confirmThen("Delete this photo?", "This can't be undone.", "Delete", async () => {
        ok(await bucket().remove([p.path]));
        const gone = ok(await db().from("photos").delete().eq("id", p.id).select("id"));
        if (!gone.length) throw new Error("That couldn't be deleted. It may already be gone.");
      });
    },

    "change-host": (b) => busy(b, async () => {
      const list = (await rpc("platform_members", { fid: b.dataset.id })).filter((p) => p.role !== "funding_host");
      if (!list.length) return toast("That family has no one else to hand over to.");
      dialog({
        title: `New Host for ${b.dataset.name}`,
        body: "<p>The current Host becomes an ordinary member. This is recorded.</p>" + select("f1", "New Funding Host", people(list)),
        submit: "Change Host",
        onSubmit: async (v) => { await rpc("platform_set_host", { fid: b.dataset.id, member_id: v("f1") }); },
      });
    }),
  };

  const changes = {
    "gift-status": (el) => busy(el, async () => {
      await rpc("set_gift_status", { eid: S.eventId, new_status: el.value });
      toast("Saved.");
    }),
  };

  return { views: { roles, kk, budget, memories, notices, platform }, actions, changes };
}
