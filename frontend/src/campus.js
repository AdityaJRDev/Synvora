const page = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Campus events</title>
  <link rel="stylesheet" href="styles/site.css">
  <script defer src="main.js"></script>
</head>
<body>
  <main>
    <svg viewBox="0 0 90 92" width="86" aria-hidden="true">
      <g transform="rotate(10 45 46)">
        <rect x="10" y="21" width="70" height="62" rx="10" fill="#8676ed"/>
        <rect x="10" y="14" width="70" height="62" rx="10" fill="#c0fc76"/>
        <path stroke="#18191e" stroke-width="5" stroke-linecap="round"
          d="M28 9v14 M62 9v14 M19 32h52 M32 51l9 9 17-18" fill="none"/>
      </g>
    </svg>
    <p class="label">STUDENT UNION / FALL TERM</p>
    <h1>What's on<span>.</span></h1>
    <label>Show
      <select id="category">
        <option>All events</option>
        <option>Tech</option>
        <option>Arts</option>
      </select>
    </label>
    <input type="search" placeholder="Find an event" aria-label="Find an event">
    <section id="events" aria-live="polite"></section>
  </main>
</body>
</html>`

const css = `body {
  background: #15161b;
  color: #f6f6fc;
  font: 1rem/1.5 system-ui, sans-serif;
}
main { max-width: 46rem; margin: 6vh auto; padding: 1rem; }
svg { float: right; width: min(18vw, 95px); }
h1 { font-size: clamp(3rem, 10vw, 6rem); letter-spacing: -.07em; margin: 0; }
.label, h1 span { color: #c0fc76; }
.label, time { font: bold .9rem monospace; letter-spacing: .1em; }
select, input {
  padding: .65rem; margin: 1rem .2rem; border-radius: .5rem;
  border: 1px solid #535664; color: white; background: #24262e;
}
input { width: min(39vw, 13rem); }
input::placeholder { color: #bbbcc8; }
article {
  display: grid;
  grid-template-columns: 5rem 1fr;
  align-items: center;
  border-top: 1px solid #414451;
  padding: 1.5rem 0;
}
time { color: #bdaeff; }
h2, p { margin: 0; }
p { color: #bbbcc8; }`

const code = `// Edit the list, then Run to check the schedule.
const events = [
  ["SEP 08", "Robotics lab", "Tech", "Studio 4"],
  ["SEP 12", "Acoustic night", "Arts", "Courtyard"],
  ["SEP 16", "Build your first app", "Tech", "Lab 2"]
];

for (const [date, title] of events) console.log(date, title);

// Open Preview to try the filters.
if (typeof document !== "undefined") {
  const filter = document.querySelector("#category");
  const search = document.querySelector("input");
  const list = document.querySelector("#events");
  function render() {
    list.replaceChildren();
    for (const [date, title, type, room] of events) {
      if (filter.value !== "All events" && type !== filter.value) continue;
      if (!title.toLowerCase().includes(search.value.toLowerCase())) continue;
      const card = document.createElement("article");
      const day = document.createElement("time");
      const details = document.createElement("div");
      const name = document.createElement("h2");
      const place = document.createElement("p");
      day.textContent = date;
      name.textContent = title;
      place.textContent = type + " · " + room;
      details.append(name, place);
      card.append(day, details);
      list.append(card);
    }
    if (!list.children.length) list.textContent = "No events match your filters.";
  }
  filter.addEventListener("change", render);
  search.addEventListener("input", render);
  render();
}`

export const campus = {
  name: 'Campus events',
  project: { version: 1, entries: [
    { path: 'index.html', folder: false, code: page },
    { path: 'main.js', folder: false, code },
    { path: 'styles', folder: true },
    { path: 'styles/site.css', folder: false, code: css },
  ] },
}
