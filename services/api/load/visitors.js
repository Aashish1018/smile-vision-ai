// What one small server has to take: 20 people on the site at once, a few of them asking the library something.
// The limits were written before the first run.   k6 run -e URL=http://localhost:8099 services/api/load/visitors.js
import http from "k6/http";
import { check, sleep } from "k6";

const URL = __ENV.URL || "http://localhost:8000";
const SECONDS = __ENV.SECONDS || "45";

export const options = {
  scenarios: {
    looking: { executor: "constant-vus", vus: 20, duration: `${SECONDS}s`, exec: "look" },
    asking: { executor: "constant-arrival-rate", rate: 2, timeUnit: "1s", duration: `${SECONDS}s`, preAllocatedVUs: 20, exec: "ask" },
    // What the load balancer does. If this gets slow, it thinks that the server is dead and starts another one.
    heartbeat: { executor: "constant-arrival-rate", rate: 2, timeUnit: "1s", duration: `${SECONDS}s`, preAllocatedVUs: 5, exec: "beat" },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    dropped_iterations: ["count<1"],
    "http_req_duration{kind:look}": ["p(95)<300"],
    "http_req_duration{kind:ask}": ["p(95)<1500"],
    "http_req_duration{kind:beat}": ["p(95)<250", "max<2000"],
  },
};

const QUESTIONS = ["how long does whitening last", "my gums bleed when I brush", "do braces hurt", "is a veneer forever", "SRP"];

// Several people, because each may only ask so much an hour.
export function setup() {
  return Array.from({ length: 10 }, (_, i) => {
    const visitor = `load-${i}-${Date.now()}`.padEnd(32, "0");
    const r = http.post(`${URL}/api/auth/visitor`, JSON.stringify({ visitor }), { headers: { "Content-Type": "application/json" } });
    if (r.status !== 200) throw new Error(`No token: ${r.status} ${r.body}`);
    return { headers: { Authorization: `Bearer ${r.json("access_token")}` } };
  });
}

const someone = (people) => people[Math.floor(Math.random() * people.length)];

export function look(people) {
  const me = someone(people);
  const get = (path) => http.get(URL + path, { ...me, tags: { kind: "look" } });
  check(get("/api/treatments?clinic=demo-andheri"), { "treatments with prices": (r) => r.status === 200 && r.json().length > 10 });
  check(get("/api/knowledge/articles"), { "the library": (r) => r.status === 200 });
  check(get("/api/scans"), { "nobody else's scans": (r) => r.status === 200 && r.json().length === 0 });
  sleep(1 + Math.random() * 2);
}

export function ask(people) {
  const me = someone(people);
  const q = encodeURIComponent(QUESTIONS[Math.floor(Math.random() * QUESTIONS.length)]);
  check(http.get(`${URL}/api/knowledge/search?q=${q}`, { ...me, tags: { kind: "ask" } }), { "an answer from the library": (r) => r.status === 200 && r.json().length > 0 });
}

export function beat() {
  check(http.get(`${URL}/healthz`, { tags: { kind: "beat" } }), { "still alive": (r) => r.status === 200 });
}
