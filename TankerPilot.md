
*AI Fleet Operations Agent for Fuel and Oil Distribution · Software Requirements Specification and Technical Design · Version 2.0 · Author: Bamlak G.

This is the complete document. It explains the idea, the users, every workflow, every requirement, and the full technical design in one place. Parts 1 to 5 explain the product. Parts 6 and 7 explain what it does. Parts 8 to 25 explain how it is built. Parts 26 to 31 cover the plan, the demo, the limits, and the terms used.

## 1. Summary

**What it is.** TankerPilot is a web application with an AI agent that helps a fuel and heating-oil distributor run its tanker trucks. The company has 20 to 100 trucks. Some are owned, some are leased, and some are rented.

**What it does.** The agent does four jobs:

- **Order to routes:** reads customer orders written in normal language and plans the delivery routes.
- **Predictive refill:** finds customers who will run out of fuel soon and creates their orders before they call.
- **Fleet cost and repair decisions:** tracks the real cost of every truck and recommends repair, rent, or reassign when a truck breaks down.
- **Driver pay:** prepares the weekly driver pay and flags mistakes.

**How it works.** The AI (Gemini) reads messy text and explains results. Normal code makes all hard decisions: truck capacity, fuel type, driver hours, route order, and pay. A person approves every outside action, such as an email or a calendar event.

**Why it matters.** Small and mid-size fuel companies still plan routes with phone calls and Excel. The agent saves dispatcher time, prevents run-outs, reduces wasted driving, shows hidden fleet costs, and lowers pay mistakes.

**What is real and what is simulated.** The AI, routing, weather, calendar, and email are real services on free tiers. Truck GPS, tank sensors, and payroll data are simulated, because real systems are paid.

## 2. The Role and the Problem

**The role.** Fleet operations manager (dispatcher) at a fuel distributor. This person has two jobs at the same time:

1. **Daily delivery work.** Decide which truck brings which fuel to which customer, in what order, and by what time.
2. **Running the fleet like a business.** Watch repairs, rented trucks, driver pay, and the true cost of each delivery.

**A normal day without the agent.** The dispatcher reads orders from emails, calls, and messages. They build routes by hand and check driver hours on paper. They answer customers who are almost out of fuel. When a truck breaks down, they phone drivers, mechanics, and rental companies. At the end of the week, they count hours and trips for pay. Repair bills and rental costs sit in folders and spreadsheets, and nobody compares them.

**What goes wrong**

- Customers run out of fuel before the delivery comes.
- Routes are longer than needed, so fuel and driver time are wasted.
- Repair and rental costs are not checked, so money leaks.
- Pay is calculated by hand, so mistakes and disputes happen.
- The dispatcher is always busy and under pressure.

**Why this role was chosen.** It has many repeated decisions, clear rules, real money at stake, and a real need for proactive action. It is not an HR or recruiting role, and it is a case where AI must do real work and take real actions, not only chat.

**Role breakdown and priority**

| Sub-function | How it is done today | Impact | In this project |
| --- | --- | --- | --- |
| Order intake and route planning | Read emails and plan routes by hand | Very high | Yes |
| Predict customer run-outs | Customer calls when the tank is almost empty | Very high | Yes |
| Fleet cost, repair, and rent decisions | Papers and Excel | Very high | Yes |
| Driver pay preparation | Count hours and trips by hand | High | Yes |
| Delay and breakdown re-planning | Phone calls | High | Future work |
| Driver hours and compliance alerts | Paper logs | High | Future work |
| Chat assistant and daily briefing | None | Medium | Future work |

## 3. Scope

**Included in this project**

- Reading customer orders and invoices with AI.
- Building optimized routes with a map view.
- Predicting tank run-outs from tank levels and the weather forecast.
- Truck cost tracking and the repair, rent, or reassign comparison.
- Weekly driver pay preparation.
- Approval screens, emails, calendar events, and an audit log.
- Scheduled daily and weekly jobs that run without anyone clicking.

**Not included (see Future Work)**

- Real truck GPS and tank sensor connections.
- Live re-planning of routes that are already running.
- Chat assistant and daily briefing email.
- Several depots and fuel stock control.
- Paying drivers, taxes, and bank connections.

## 4. Key Design Ideas

1. **AI proposes, code decides.** The AI is good with language, so it reads orders and invoices and writes explanations. It is not trusted with hard rules. Capacity, fuel type, driver hours, and pay are checked by normal code, so the AI can never approve an unsafe plan.
2. **A human stays in control.** Anything that leaves the system or spends money needs approval. The manager can set low-risk actions to run automatically.
3. **Everything can be repeated safely.** Jobs and messages use idempotency keys. If a job runs twice, there are no double emails or double orders.
4. **Proactive by design.** The agent does not wait for questions. Scheduled jobs check tanks, weather, and pay every day or week.
5. **Testable core.** The planner, forecast, cost, and pay logic are plain functions, so they can be tested without the AI.
6. **Free tier first, ready to grow.** The demo runs on free tiers. Each module can later move to its own service.

## 5. Users and Roles

| Role | Who | What they do in the system |
| --- | --- | --- |
| Dispatcher | Plans daily deliveries | Enters orders, reviews and approves plans, handles breakdowns, reviews repair invoices |
| Manager | Owns costs, pay, and settings | Approves pay, sets autonomy levels and pay rules, reads cost reports and the audit log |
| Viewer | Owner or office staff | Read-only access to dashboards |
| Driver | Delivers the fuel | Does not log in. Receives route manifests and pay summaries by email |
| Customer | Buys fuel | Does not log in. Receives order confirmations and ETA emails |

## 6. Workflows in Detail

All four workflows follow the same loop: a trigger starts the work, the AI understands messy input, code makes the hard decisions, a person approves, and then the agent acts.

&#91;embedded content: the shared agent loop\]

### 6.1 Order to optimized routes

**Goal:** turn a messy customer order into approved delivery routes.

**Trigger:** the dispatcher pastes a customer message into the order form (or a refill order arrives from the predictive refill job).

| Step | What happens | Done by |
| --- | --- | --- |
| 1. Read | Takes out customer, site, fuel type, quantity, unit, deadline, and notes. Each field gets a confidence level. Missing details are listed. | Gemini |
| 2. Check | Matches the customer and site to saved records, converts the unit, and checks that the deadline is in the future | Backend rules |
| 3. Locate | Gets map points and drive times between the depot and all stops | OpenRouteService |
| 4. Plan | Assigns orders to trucks and sets the stop order, within capacity, fuel type, time windows, and driver hours | Route planner |
| 5. Validate | A separate checker rebuilds every route and rejects any plan that breaks a rule | Checker |
| 6. Explain | Writes a short plain-language reason for each route, with distance and cost | Gemini |
| 7. Approve | The dispatcher sees the routes on the map and clicks Approve, Edit, or Reject | Dispatcher |
| 8. Act | Sends driver manifests and customer ETA emails, and creates calendar events | Gmail or Resend, Google Calendar |

**Example.** The customer writes: "Hi, we need 2,000 gallons of diesel at the Hargrove yard by Thursday morning. Gate opens at 7. Thanks, Mike." The AI returns this (confidence is shown per field):

```json
{
  "customer": { "value": "Hargrove Construction", "confidence": "high" },
  "site": { "value": "Hargrove Yard", "confidence": "high" },
  "product": { "value": "diesel", "confidence": "high" },
  "quantity": { "value": 2000, "unit": "gal", "confidence": "high" },
  "deadline": { "value": "Thursday 12:00", "confidence": "medium" },
  "accessWindow": { "value": "from 07:00", "confidence": "high" }
}
```

The deadline has medium confidence because "morning" is not an exact time. The screen highlights it so the dispatcher can confirm it. After planning, the explanation reads like this (example): "Truck 7 (owned) delivers to Hargrove Yard first and then Pine Street. This keeps the driver inside the driving limit and uses fewer miles than the simple nearest-stop plan."

**Result:** approved routes, driver manifests, customer ETAs, calendar events, and an audit log entry for every step.

### 6.2 Predictive refill (proactive)

**Goal:** find customers who will run out of fuel soon, before they call.

**Trigger:** Cloud Scheduler runs the daily job every morning. No one clicks anything.

| Step | What happens | Done by |
| --- | --- | --- |
| 1. Check data | Looks for tanks with old or missing readings and raises an alert | Backend |
| 2. Get forecast | Loads the temperature forecast for each customer area | Open-Meteo |
| 3. Predict | Calculates days of fuel left for every tank | Forecast engine |
| 4. Decide | Tanks that will run low before the next delivery slot get a draft order. Very low tanks raise an urgent alert | Backend rules |
| 5. Plan | The new orders go into the route planner (workflow 6.1) | Route planner |
| 6. Notify | The dispatcher gets one approval request and one summary email | Backend, Gmail or Resend |

```latex
\text{HDD} = \max(0,\; T_{base} - T_{avg}) \qquad \text{use per day} = a + k \times \text{HDD} \qquad \text{days left} = \frac{L - R}{\text{use per day}}
```

**Example (made-up numbers).** A tank has 1,100 gallons. The reserve is 500 gallons. The tank's base use a is 20 gallons per day, and k is 6 gallons per heating degree day. A cold snap brings 40 heating degree days, so use per day is 20 + 6 x 40 = 260 gallons. Days left = (1,100 - 500) / 260 = 2.3 days. The next delivery slot is in 2 days, plus a 1-day safety buffer, so 3 days are needed. 2.3 is less than 3, so the agent creates a draft order today.

**Result:** orders appear before the customer calls, and critical tanks reach the dispatcher at once.

### 6.3 Fleet cost and repair, rent, or reassign

**Goal:** show the real cost of each truck and help decide what to do when a truck breaks down.

**Trigger:** the dispatcher adds a repair invoice, or a truck breakdown event arrives.

| Step | What happens | Done by |
| --- | --- | --- |
| 1. Registry | Each truck is marked owned, leased, or rented with its cost structure | Database |
| 2. Read invoice | Takes out truck, problem, parts, labor, total cost, downtime days, and odometer | Gemini |
| 3. Update costs | Recalculates cost per mile and cost per delivered gallon for the truck, and flags unusual repair costs | Cost engine |
| 4. Compare | Tests three options with the route planner: repair, rent a replacement, or reassign the stops | Cost engine and planner |
| 5. Recommend | Shows the options with totals and risks in simple words | Gemini |
| 6. Approve and act | Drafts the rental request email, books the repair in Google Calendar, sets the truck status, and plans again | Dispatcher, then Gmail and Calendar |

**Example (made-up numbers).** Truck 12 is owned and breaks down. The mechanic needs 4 days and quotes 2,800. A rental truck costs 350 per day plus a 150 delivery fee and arrives in 1 day.

| Option | Direct cost | Urgent orders late | Note |
| --- | --- | --- | --- |
| Repair and wait | 2,800 | 2 | Other trucks cannot cover all stops |
| Rent a replacement | 4 x 350 + 150 = 1,550 | 0 | Covers all stops after a 1-day wait |
| Reassign stops | 0 | 3 | Cheapest in cash but misses deadlines |

The planner also adds the extra distance and driver time of each option, which are not shown here. In this example, renting is recommended, because it is the cheapest option with no late urgent orders.

### 6.4 Driver pay preparation (proactive)

**Goal:** calculate driver pay correctly and save time for the accountant.

**Trigger:** Cloud Scheduler runs the weekly job every Monday morning.

| Step | What happens | Done by |
| --- | --- | --- |
| 1. Collect | Takes shifts, trips, and delivered volume from finished routes | Backend |
| 2. Calculate | Applies the manager's pay rules: hourly rate, overtime, trip bonus, volume bonus | Pay engine |
| 3. Check | Flags missing end times, overlapping or too-long shifts, hours that do not match GPS, and strange overtime | Pay engine |
| 4. Review | The manager fixes data if needed and approves | Manager |
| 5. Export | Creates a CSV file for the accountant and emails each driver a pay summary | Gmail or Resend |

```latex
\text{gross} = r \cdot h_{reg} + 1.5\, r \cdot h_{ot} + b_{trip} \cdot n_{trips} + b_{vol} \cdot \frac{\text{gallons}}{1000}
```

**Example (made-up numbers).** A driver earns 20 per hour, worked 46 hours (40 regular and 6 overtime), made 12 trips with a 10 bonus per trip, and delivered 24,000 gallons with a 5 bonus per 1,000 gallons. Gross pay = 800 + 180 + 120 + 120 = 1,220.

TankerPilot only prepares payroll. It does not pay anyone, and it holds no bank data.

## 7. Requirements

### Functional requirements

| ID | The system shall | Area |
| --- | --- | --- |
| FR-1 | Accept a pasted customer order and take out the order details with AI | Order to routes |
| FR-2 | Ask for missing details and not guess | Order to routes |
| FR-3 | Build routes that respect capacity, fuel type, delivery time, and driver hours | Order to routes |
| FR-4 | Show routes on a map with a simple explanation, distance, and estimated cost | Order to routes |
| FR-5 | Let the dispatcher approve, edit, or reject every plan | Order to routes |
| FR-6 | After approval, send driver and customer emails and create calendar events | Order to routes |
| FR-7 | Check tank levels every day and predict days left using the weather forecast | Predictive refill |
| FR-8 | Create draft orders and urgent alerts for tanks that are low | Predictive refill |
| FR-9 | Keep owned, leased, and rented trucks with their costs | Fleet cost |
| FR-10 | Read repair invoices with AI and save them as records | Fleet cost |
| FR-11 | Calculate cost per mile and per delivery for each truck and flag unusual costs | Fleet cost |
| FR-12 | Compare repair, rent, and reassign when a truck breaks down, and recommend one | Fleet cost |
| FR-13 | Calculate weekly driver pay from hours, trips, and rules, and flag problems | Driver pay |
| FR-14 | After approval, export the pay summary as CSV and email each driver | Driver pay |
| FR-15 | Save every action in an audit log | All |

### Non-functional requirements

- **Cost:** everything runs on free tiers. No credit card is needed.
- **Safety:** truck capacity, fuel type, and driver hours are checked by code, not by AI.
- **Control:** no email is sent without approval, unless the manager turns on auto mode for a simple action.
- **Speed:** read an order in under 10 seconds. Plan about 8 trucks and 30 stops in under 30 seconds.
- **Privacy:** the demo uses fake data. Secret keys are kept outside the code.
- **Trust:** every action is saved in an audit log with the time and the reason.
- **Reliability:** repeated jobs and retries never create duplicate orders or emails.

## 8. System Architecture

TankerPilot is a web application. A React frontend talks to a Node.js + Express backend running on Cloud Run. The backend holds the business logic, saves data in Firestore, and calls outside services: Gemini, OpenRouteService, Open-Meteo, Google Calendar, and email. Two automatic inputs start work without a user: Cloud Scheduler (daily and weekly jobs) and a data simulator that sends GPS and tank readings.

&#91;embedded content: system architecture\]

**Frontend screens**

- **Live map:** trucks, stops, and routes, with markers for delays and low tanks.
- **Orders and approvals:** each plan shows the reason, the draft messages, and the buttons Approve, Edit, and Reject.
- **Order form:** paste a customer email and see it become a structured order.
- **Fleet and costs:** every truck (owned, leased, or rented), its repair history, and cost per mile.
- **Customers:** tank levels and the predicted run-out date.
- **Driver pay:** weekly pay summary, flags, and CSV download.
- **Audit and jobs:** history of actions and scheduled job runs.

**Backend modules**

- **AI service:** calls Gemini for reading and explaining, and checks every result.
- **Route planner:** builds and improves routes in a worker thread.
- **Policy engine:** decides which actions need approval.
- **Job runner:** runs scheduled jobs with locks and retries.
- **Forecast, cost, and pay engines:** plain calculation modules.
- **Action layer:** sends emails, creates calendar events, and writes the audit log.

## 9. Technology Stack

| Layer | Choice | Reason |
| --- | --- | --- |
| Frontend | React 18, Vite, TypeScript, Tailwind, TanStack Query, react-leaflet, Recharts | Fast to build, typed, free maps and charts |
| Backend | Node.js 20, Express, TypeScript, Zod | Shared types and schemas with the frontend |
| AI | Gemini 2.5 Flash through the official Google GenAI SDK | Structured JSON output, free tier |
| Route planner | Custom TypeScript solver in worker threads | No native dependencies; the API stays responsive while it runs |
| Database | Firestore | Free tier, realtime listeners, no server to manage |
| Scheduler | Cloud Scheduler calling HTTPS endpoints with an OIDC token | Always Free (3 jobs) |
| Email and calendar | Gmail API or Resend; Google Calendar API | Free tiers |
| Maps and routing | Leaflet with OpenStreetMap tiles; OpenRouteService | Free |
| Hosting | Cloud Run (API), Firebase Hosting (web app) | Free tiers |
| Auth | Firebase Authentication (Google sign-in) | Free, simple roles |
| Logging | pino JSON logs to Cloud Logging | Free allowance |
| Testing | Vitest, fast-check, Supertest, msw, Playwright | Unit, property, API, mock, and end-to-end tests |
| CI | GitHub Actions | Lint, test, build, deploy |

The project is one repository with three folders: `apps/web`, `apps/api`, and `packages/shared` (types and Zod schemas used by both sides).

## 10. Data Model

| Collection | Key fields | Notes |
| --- | --- | --- |
| `customers` | name, contacts, billing terms | One customer can have many sites |
| `sites` | customerId, address, lat, lng, access window, vehicle limits | Address is geocoded once and saved |
| `tanks` | siteId, product, capacity, reserve, last level, base use, k factor, confidence | A site can have several tanks |
| `tank_readings` | tankId, time, level, source | Time series; a big jump up marks a delivery |
| `orders` | siteId, product, quantity, deadline, priority, source, state, raw text, parse confidence, version | Source is email, auto (refill), or manual |
| `trucks` | plate, ownership (owned, leased, rented), compartments, allowed products, cost per mile, fixed daily cost, status, odometer | Cost fields depend on ownership |
| `rentals` | truckId, vendor, daily rate, start, end, status | Only for rented trucks |
| `drivers` | name, pay rules, weekly hour limit, license expiry, status | Pay rules are configurable |
| `shifts` | driverId, truckId, start, end, driving hours, routeId | Source for hours and pay |
| `plans` | date, objective value, routes, unassigned orders, explanation, validation result, state, version | One plan can hold many routes |
| `routes` | planId, truckId, driverId, stops (sequence, ETA, volume per compartment), distance, duration, cost | A truck can have up to two trips per day |
| `repairs` | truckId, date, component, parts, labor, total cost, downtime days, odometer, source, confidence | Created from parsed invoices |
| `approvals` | type, target, payload, state, requested time, decided by, reason | State: pending, approved, rejected, expired |
| `messages` | type, recipient, subject, body, state, idempotency key, provider id | State: draft, sent, failed |
| `pay_periods` | start, end, state, lines (hours, overtime, trips, volume, gross, flags), approved by | One document per week |
| `alerts` | type, severity, reference, state | Low tank, expired license, cost anomaly |
| `job_runs` | name, date, state, steps, lock, timing | Used for locks and for history |
| `audit_log` | time, actor (user, agent, job), action, entity, change summary, reason | Written for every action |

**Order states.** RECEIVED, then PARSED, then NEEDS\_INFO (if details are missing), READY, PLANNED, PENDING\_APPROVAL, APPROVED, DISPATCHED, and DELIVERED. Other end states are CANCELLED, FAILED, and EXPIRED. Every change is saved with a version number, so two users cannot overwrite each other by mistake (optimistic locking).

## 11. API Design

All `/api` routes need a signed-in user. Every request body is checked with Zod before any logic runs.

| Endpoint | Purpose | Access |
| --- | --- | --- |
| `POST /api/orders/parse` | Send raw text, get a parsed order draft with confidence per field | Dispatcher |
| `POST /api/orders` | Confirm and save an order | Dispatcher |
| `GET /api/orders` | List orders with filters (state, date, customer) | Dispatcher |
| `POST /api/plans` | Build a plan for a date from all ready orders | Dispatcher |
| `GET /api/plans/:id` | Get a plan with routes, explanation, and validation | Dispatcher |
| `PATCH /api/plans/:id` | Edit a plan (move a stop, change a truck); runs the checker again | Dispatcher |
| `POST /api/approvals/:id/approve` and `/reject` | Decide an approval; approve re-checks the plan first | Dispatcher, Manager |
| `GET /api/customers/:id/forecast` | Tank level, days left, and confidence | Dispatcher |
| `POST /api/trucks/:id/events` | Report a breakdown or a status change | Dispatcher |
| `POST /api/trucks/:id/options` | Compare repair, rent, and reassign for a broken truck | Dispatcher |
| `POST /api/repairs/parse` and `POST /api/repairs` | Read an invoice with AI, then save the record | Dispatcher |
| `GET /api/pay/periods/:id` | Pay summary with flags | Manager |
| `POST /api/pay/periods/:id/approve` | Approve pay and create the CSV and driver emails | Manager |
| `GET /api/pay/periods/:id/export.csv` | Download the pay file | Manager |
| `GET /api/events` | Server-sent events for progress of long tasks | Signed-in user |
| `GET /api/audit` | Search the audit log | Manager |
| `POST /ingest/telemetry` | Receive GPS and tank readings | API key |
| `POST /jobs/daily` and `/jobs/weekly` | Start scheduled jobs | Scheduler OIDC token only |

## 12. AI Layer

Gemini is used only where language is the problem. Every AI result is checked by code before the system uses it.

| Task | AI input | AI output | Check before use |
| --- | --- | --- | --- |
| Read a customer order | Raw text, list of known customers and sites | JSON: customer, site, product, quantity, unit, deadline, notes, confidence per field | Zod schema and business rules (known product, quantity above zero, deadline in the future) |
| Read a repair invoice | Invoice text or PDF | JSON: truck, component, parts, labor, total, downtime days, odometer | Zod schema; parts plus labor must match the total |
| Explain a plan | Plan JSON | Short plain-language summary | Every number and name in the text must exist in the plan JSON |
| Explain repair or rent options | Cost table JSON | Short recommendation text | Same number check |
| Write messages | Template and data | One short friendly sentence added to a fixed template | Facts (time, quantity, address) come from code, never from the AI |

**Reliability measures**

- **Structured output.** Gemini is called with a response schema and temperature 0. One call does one task.
- **Retry with feedback.** If the output fails the schema, the call is repeated up to 2 times with the error message added. If it still fails, the order goes to NEEDS\_INFO and the screen shows a manual form with any fields that were found.
- **Confidence.** Each field has a confidence level from the model, plus rule checks. Low-confidence fields are highlighted for the dispatcher and are never accepted automatically.
- **Grounded explanations.** The explanation call sees only the plan JSON. A checker compares all numbers in the text with the JSON. If anything does not match, the system shows a fixed template explanation instead.
- **Units.** Quantities in liters, barrels, or gallons are converted to one base unit, and the original text is kept.
- **Prompt injection defense.** Customer emails are untrusted input. The text goes into a data field, the prompt says to treat it only as data, and the AI call has no tools, so it cannot send, change, or delete anything. Output must be valid JSON that matches the schema. Emails with instruction-like text are flagged for review.
- **Rate limits and cost.** AI calls go through a small queue (2 at a time) with backoff on rate-limit errors. Results are cached by a hash of the input. If the free quota ends, the app keeps working with manual forms.
- **Prompt versions.** Prompts are stored in files with a version id. The version is saved in the audit log with each result.

## 13. Route Planner

**Problem type.** A capacitated vehicle routing problem with time windows, multi-compartment trucks, up to two trips per truck per day, a mixed fleet (owned, leased, rented), and driver hour limits.

**Inputs**

- Orders: site, product, quantity, deadline or time window, priority.
- Trucks: compartments and sizes, allowed products, cost per mile, fixed daily cost, status, depot.
- Drivers: hours already worked and hours left.
- A drive time and distance matrix between the depot and all sites.
- Service time at each stop: a fixed time (for example 10 minutes) plus quantity divided by the pump rate.

**Hard constraints** (a plan that breaks one is rejected)

1. Each compartment carries one product. An order can be split across compartments of one truck. Loaded quantity can never exceed compartment size.
2. The truck must be allowed to carry the product.
3. Urgent orders must arrive before the deadline and inside the site's access window.
4. Driver limits (configurable, default based on US FMCSA rules): 11 hours of driving, a 14-hour duty window, and a 30-minute break after 8 hours of driving.
5. At most 2 trips per truck per day, with a reload time at the depot between trips.
6. Site rules, such as maximum truck length or no-delivery hours.
7. Trucks that are out of service are never used.

**Objective** (lower is better)

```latex
\min \; \sum_{k} \left( F_k \cdot u_k + c_k \cdot d_k \right) + \sum_{k} w \cdot h_k + P_{late} \sum_{i} \ell_i + P_{miss} \cdot m
```

F is the fixed daily cost of truck k, u is 1 if the truck is used, c is its cost per mile, d is its distance, w is the driver cost per hour, h is duty hours, l is lateness of order i, and m is the number of orders left unserved. The penalties P are large, so the solver serves every order if possible. Rented trucks have a high fixed cost, so the solver uses them only when they lower the total.

**Algorithm**

1. **Matrix.** Collect all unique coordinates and call the OpenRouteService matrix endpoint once. Save the results in a cache (7 days). If the service fails, use straight-line distance multiplied by a detour factor of 1.3, and mark the plan as approximate.
2. **Prepare orders.** Sort by priority and deadline. Orders larger than any truck are split into parts.
3. **Build a first plan.** Insert orders one by one at the cheapest feasible position. Try trucks in order of cost: owned, leased, then rented.
4. **Improve.** Run local search with these moves: relocate a stop, swap two stops, 2-opt inside a route, and exchange stops between routes. Accept a move only if it keeps the plan feasible and lowers the objective. The search has a time budget of 5 seconds and uses a fixed random seed, so the same input always gives the same plan.
5. **Validate.** A separate checker rebuilds every route from zero (loads, times, hours). Any violation rejects the plan and is logged as a bug.
6. **Report.** The result holds routes, ETAs, orders that could not be served with a reason for each, the cost breakdown, and a comparison with a simple nearest-neighbor baseline.

The solver runs in a worker thread, so the API stays responsive. For up to about 100 stops, it should finish inside the time budget. Larger sizes are covered in section 22.

**Changes after a plan exists.** When a dispatcher edits a plan or a truck breaks down, the planner runs again. Stops already completed or in progress are frozen, and only the remaining stops are planned again.

## 14. Predictive Refill Model

**Daily use model.** Use depends on cold weather. The model uses heating degree days (HDD), which measure how far the day's average temperature is below a base temperature (65 F or 18.3 C). The formulas are in section 6.2. L is the current level and R is the reserve (the level the tank should not go below). For a forecast, the system adds the expected use day by day for the next 7 days until the tank reaches R.

**Calibration**

- For each tank, daily use is calculated from tank readings. Days with a delivery are removed (a jump of more than 10 percent of capacity between two readings marks a delivery).
- The values a and k are fitted by ordinary least squares on the last 30 to 60 days.
- With fewer than 14 valid days, the system uses the average of similar tanks (same product and size) and sets confidence to low.
- When confidence is medium or low, the system uses a higher estimate of use (80th percentile of past residuals), so it plans a delivery earlier instead of later.

**When an order is created**

- A delivery is needed when days left is below the lead time plus a safety buffer. Lead time is the days until the next truck slot (default 2). The buffer is 1 day, and it grows when a cold snap, a weekend, or a holiday is ahead.
- A tank is critical when the level is below 10 percent or days left is below 1. Critical tanks create an urgent alert and an urgent order.
- Order size fills the tank to a target level of 90 percent. Drops below a minimum size (for example 500 gallons) wait, to avoid wasted trips.
- **Bundling.** If another site near a planned stop will reach its threshold within 3 days and the drop is large enough, the system adds it to the same route when the extra distance is smaller than the cost of a separate trip later.

**Quality check.** The model is tested on simulated usage data. The main measure is the mean error of predicted days left, and the target is within 1 day.

## 15. Fleet Cost and Rent-or-Repair Engine

**Cost per truck.** Each truck has a cost structure that depends on ownership.

| Cost item | Owned | Leased | Rented |
| --- | --- | --- | --- |
| Vehicle cost | Depreciation per month | Monthly lease payment | Daily rental rate times days |
| Fuel | Yes | Yes | Yes |
| Repairs and maintenance | Yes | Depends on the lease (set per truck) | Usually paid by the vendor |
| Insurance | Yes | Yes | Included or extra fee (set per rental) |
| Extra fees | None | Mileage fees if any | Delivery and pickup fee, mileage fees |

The system reports two numbers for every truck and every period: **cost per mile** (total cost divided by miles driven) and **cost per delivered gallon** (total cost divided by gallons delivered). Fixed costs are shared across the days of the period, so a truck that sits idle looks expensive, as it should.

**Flags**

- A repair costs much more than similar trucks. The system compares cost per mile with trucks of the same class using the median and the median absolute deviation, and flags a robust z-score above 3.
- The same component fails twice in 90 days.
- Repair spending in the last 12 months is above a set share of the truck's value (default 50 percent), so the truck becomes a replacement candidate.

**Repair, rent, or reassign.** Each option is tested by running the same route planner again, so every option uses the same cost rules.

| Option | What is tested | Cost counted |
| --- | --- | --- |
| Repair | The truck is unavailable for D days (from the mechanic's estimate) | Repair cost plus the planner cost of the remaining trucks for D days, including late orders |
| Rent a replacement | A rented truck becomes available after the vendor's lead time | Rental rate times days, delivery and pickup fee, plus the planner cost with the extra truck |
| Reassign | The broken truck is removed and other trucks take its stops | Planner cost with one less truck, including lateness penalties |

```latex
\text{total cost}(option) = \text{direct cost}(option) + \text{planner cost}(option)
```

The system shows each option with its total cost, the number of late orders, and the best and worst case when the repair time is uncertain. The recommended option is the cheapest one with no late urgent orders. After the dispatcher approves, the agent drafts the rental request email, books the repair slot in Google Calendar, sets the truck status to IN\_REPAIR with a return date, and runs the planner again.

## 16. Driver Pay Engine

**Inputs.** Shifts (start, end, driving hours), finished routes (trips and delivered volume), and each driver's pay rules.

**Rules (set by the manager)**

- Hourly rate, with overtime after 40 hours in a week at 1.5 times the rate.
- Bonus per trip and bonus per 1,000 gallons delivered (optional).
- Night differential and minimum pay per shift (optional).

**Checks.** The engine flags a driver line when:

- a shift has no end time, or two shifts overlap
- a shift is longer than the legal limit
- logged hours differ from GPS hours by more than 15 percent
- a trip has no driver, or a shift is duplicated
- overtime is far above the driver's own 8-week average

**Process.** The weekly job creates a pay period in the DRAFT state. Running the job again for the same week replaces the draft but never touches an approved period. The manager reviews the flags, fixes data, and approves. Approval locks the period (APPROVED), creates the CSV for the accountant, and sends each driver a summary. Later corrections are added as adjustment lines in the next period and never change a locked one.

**Details.** Money is stored as whole cents to avoid rounding errors. Weeks start on Monday in the company time zone, and a shift that crosses midnight belongs to its start date. CSV columns: driver id, name, period, regular hours, overtime hours, trips, volume, gross pay, and flags. Only the manager role can see pay data.

## 17. Scheduler and Proactive Jobs

| Job | When | Steps |
| --- | --- | --- |
| Daily | Every morning, company time zone | 1. Check for stale sensor data. 2. Fetch the weather forecast. 3. Run the forecast for every tank. 4. Create or refresh draft refill orders. 5. Raise critical alerts. 6. Build a draft plan. 7. Create the approval request and notify the dispatcher. |
| Weekly | Monday morning | 1. Build the pay period draft. 2. Run the pay checks. 3. Build the truck cost report and flags. 4. Notify the manager. |
| Spare | Every few hours | Remind about approvals pending too long, and expire old plans. |

**How a job runs safely**

- Cloud Scheduler sends an HTTPS request with an OIDC token. The backend checks the token audience and service account. Any other caller gets a 403.
- At the start, the job creates a lock document (job name plus date) in a transaction, with a lease time of 15 minutes. If the lock already exists and is still valid, the new request stops. This prevents double runs.
- Every step is idempotent. For example, a refill order uses the key tank id plus date, so a second run updates the same order and does not create a copy.
- The result of each step is saved. If a job fails halfway, the next try continues from the failed step.
- A failed step does not stop the other steps. The failure becomes an alert and appears in the job history.
- Cloud Scheduler retries failed calls with backoff. The job stays inside the Cloud Run request time limit by design (small data). For bigger fleets, steps move to a task queue (see section 22).

## 18. Approval and Autonomy Policy

| Action | Default level | Can the manager set auto? |
| --- | --- | --- |
| Create a draft refill order | Auto | Already auto (internal and reversible) |
| Build a draft plan | Auto | Already auto |
| Approve and send a route plan to drivers | Approval | Yes, after the manager trusts the system |
| Customer ETA message | Approval | Yes, for small ETA changes only |
| Calendar events for an approved plan | Auto after plan approval | Already auto |
| Rental request to a vendor | Approval | No |
| Critical low-tank alert to the dispatcher | Auto | Already auto |
| Pay file and driver pay emails | Manager approval | Never |

**How the policy engine works**

- The rules are stored as data, with three levels: Suggest only, Approve then act, and Auto-act. Code reads them, and every decision is saved in the audit log.
- An approval holds a snapshot of the proposal and a version hash.
- When someone clicks Approve, the system checks again that the data version has not changed and that the plan is still valid (truck status, driver hours, order states). If anything changed, the approval expires and the dispatcher sees a message to review the new plan.
- Approvals also expire after a set time (default 12 hours).

## 19. External Services and Free-Tier Budget

| Service | What it is used for | Free tier |
| --- | --- | --- |
| Gemini 2.5 Flash (Google AI Studio) | Read orders and invoices, explain plans | Free, no card |
| OpenRouteService | Drive times and route lines between stops | Free key |
| Open-Meteo | Temperature forecast for fuel use prediction | Free, no key |
| Google Calendar API | Delivery schedule and repair bookings | Free |
| Gmail API or Resend | Driver manifests, customer ETAs, pay summaries | Free |
| Leaflet and OpenStreetMap | Map display | Free |

This is more than the two free APIs the assignment requires. Real truck tracking and tank sensors are paid, so a **data simulator** sends GPS and tank data to the same endpoint a real provider would use.

**Free-tier budget for the demo.** Limits can change, so I will check them when I build.

| Resource | Free limit (to verify) | Expected demo use |
| --- | --- | --- |
| Gemini 2.5 Flash | About 15 requests per minute and 1,500 per day | Fewer than 100 per day |
| OpenRouteService | About 500 matrix requests per day | A few per day, thanks to the cache |
| Firestore | About 50,000 reads and 20,000 writes per day | Under 5,000 writes per day |
| Cloud Run | 2 million requests and 180,000 vCPU-seconds per month | Far below the limit |
| Cloud Scheduler | 3 jobs | 3 jobs |
| Resend | 100 emails per day | Under 30 per day |

## 20. Security and Privacy

- **Sign-in and roles.** Users sign in with Firebase Authentication. There are three roles: Dispatcher, Manager, and Viewer. The backend checks the role on every route, and Firestore security rules block direct access. The frontend is never trusted. Pay data is visible to the Manager role only.
- **Machine access.** Scheduler calls use OIDC tokens. The telemetry endpoint uses one API key per source. Keys are stored hashed and can be rotated.
- **Secrets.** API keys live in environment variables or Secret Manager. They are never in the repository, and `.env.example` shows the names only.
- **Input safety.** Every request is checked with Zod. Body size is limited (1 MB, and 10 MB for invoice files). The app uses `helmet` headers, a CORS allow-list, and `express-rate-limit` per user and per IP.
- **Output safety.** React escapes all text. AI text is never inserted as HTML. Email templates escape every inserted value.
- **Minimal permissions.** Google OAuth asks only for permission to create calendar events and to send email.
- **Privacy.** Logs do not contain personal data (emails and phone numbers are masked). Raw customer emails are deleted after a set time (default 90 days). The demo uses synthetic data only.
- **Supply chain.** Dependencies are checked with `npm audit` and Dependabot, and package versions are pinned.

## 21. Edge Cases and Failure Handling

| Area | Edge case | How the system handles it |
| --- | --- | --- |
| Orders | Quantity is unclear ("top it up", "full load") | Marks the field low confidence, suggests a quantity from the tank level, and asks the dispatcher to confirm |
| Orders | Two orders in one email | Splits them into two drafts, each confirmed separately |
| Orders | The same email is pasted twice | A duplicate check (normalized text, customer, date) shows a warning |
| Orders | Units are liters, barrels, or missing | Converts to the base unit and keeps the original text; asks when the unit is ambiguous |
| Orders | Unknown customer or site | Shows the 3 closest matches; otherwise opens a new-customer form |
| Orders | Deadline missing or in the past | State becomes NEEDS\_INFO; nothing is planned until fixed |
| Orders | Order is bigger than any single truck | Splits it across trucks or trips and shows the reason |
| Orders | The email contains instructions aimed at the AI | The AI has no tools, output is schema-checked, and the email is flagged for review |
| Planner | No feasible plan for an order | The order appears in the unassigned list with a reason and options (rent a truck, move the deadline) |
| Planner | OpenRouteService is down or over its limit | Uses cached matrix, then straight-line distance times 1.3, and marks the plan approximate |
| Planner | An address cannot be geocoded | The dispatcher confirms the point on the map, and it is saved |
| Planner | A driver would pass the hour limit | Stops move to another driver or the next day; the limit is never exceeded |
| Planner | A truck becomes unavailable after approval | An alert appears and the planner runs again with finished and running stops frozen |
| Planner | Daylight saving time changes | Times are stored in UTC with the company time zone, and there are tests for DST days |
| Planner | Two dispatchers edit the same plan | Version check; the second save gets a conflict message |
| Refill | A sensor is offline or stale (over 24 hours) | Uses the last estimate with lower confidence and raises an alert |
| Refill | A reading is impossible (below 0, above capacity, wild jump) | The reading is rejected until a second reading confirms it |
| Refill | A delivery just happened (level jumps up) | Saved as a delivery event and excluded from the use calculation |
| Refill | A new tank has no history | Uses the average of similar tanks, sets low confidence, and plans a larger safety buffer |
| Refill | The weather service fails | Uses the last saved forecast, or the monthly average if none, and marks it |
| Refill | Summer, no heating use | HDD is 0, so only the base use a is counted |
| Refill | A site has several tanks | Each tank is tracked; one order can serve several tanks |
| Refill | An open order already exists for the tank | The idempotency key updates it and creates no copy |
| Fleet cost | An invoice is unreadable or low confidence | Nothing is saved automatically; a manual form opens |
| Fleet cost | The same invoice is entered twice | Duplicate check on truck, date, invoice number, and total |
| Fleet cost | Odometer is missing or goes backward | The record is flagged, and cost per mile uses the last valid value |
| Fleet cost | A rental is returned early or extended | The rental record is updated, and costs are recalculated |
| Fleet cost | The repair time estimate changes | The option comparison runs again and shows the new totals |
| Pay | A shift has no end time | The line is flagged and cannot be approved until fixed |
| Pay | A shift crosses midnight or the week boundary | It belongs to its start date (the rule is configurable) |
| Pay | The pay rate changes during the period | Rates have valid-from dates, and hours are split by date |
| Pay | The weekly job runs twice | The draft is replaced; an approved period is never changed |
| System | The AI returns invalid JSON | Retries with the error message, then opens a manual form |
| System | The AI quota is used up | Requests wait in the queue with backoff, and the app shows a notice; manual forms still work |
| System | An email fails to send | Retries 3 times with backoff, then shows FAILED; the idempotency key prevents double sends |
| System | A Google token expires or is revoked | Refreshes it; if that fails, shows a reconnect alert and holds the action |
| System | The scheduler sends the same job twice | The job lock stops the second run |
| System | Cloud Run cold start | The first request can take a few seconds; the app shows a loading state |

## 22. Scalability

The backend is stateless. All state is in Firestore, so Cloud Run can run many instances. The frontend uses Firestore realtime listeners for lists and server-sent events only for progress of long tasks. This works across instances. The table shows how each part grows, starting from the demo size.

| Dimension | MVP (demo) | About 10 times larger | About 100 times larger |
| --- | --- | --- | --- |
| Fleet and stops per day | 8 trucks, 30 stops | 80 trucks, 300 stops: split stops into regions and plan each region in parallel; use a stronger search method (adaptive large neighborhood search) with a time budget | 800 trucks, 3,000 stops: planner becomes a separate worker service, or a dedicated solver (OR-Tools or VROOM) behind the same interface |
| Routing data | OpenRouteService free plan with cache | Cache all site-to-site times; use a paid plan | Self-host OSRM or Valhalla |
| Database | Firestore | Firestore with planned indexes and batched writes | PostgreSQL with PostGIS for geo queries and reports; time-series store for tank readings |
| Telemetry intake | One HTTP endpoint | Batch uploads | Pub/Sub with a stream processor |
| Scheduled jobs | One request per job | Steps become tasks in Cloud Tasks | A workflow engine (Cloud Workflows or Temporal) |
| AI calls | Free tier, queue, cache | Paid tier, request batching | Vertex AI, prompt caching, and smaller models for simple fields |
| Customers of the product | One company | A tenant id on every document, per-tenant settings, and stricter security rules | Separate projects or databases for large tenants |
| Depots and stock | One depot | Several depots: the planner chooses the depot for each trip | Product stock per depot as a planner constraint |
| Live updates | Firestore listeners | Same | A managed realtime service if connections grow |

**Main bottleneck.** The planner uses the most CPU. It runs in worker threads, with a fixed time budget, and Cloud Run concurrency for plan requests is set low so one heavy plan does not slow others. The planner module has a clear interface (orders, trucks, matrix in; routes out), so a stronger solver can replace it without changing the rest of the system.

## 23. Testing and Evaluation

| Level | What is tested | Tools |
| --- | --- | --- |
| Unit tests | Planner moves, the constraint checker, HDD and regression, cost formulas, pay rules | Vitest |
| Property-based tests | For random problems, a produced plan never breaks a constraint; the same input gives the same plan; delivered volume equals ordered volume | fast-check |
| AI evaluation | A golden set of 30 or more labeled customer messages and 10 or more invoices; field accuracy is measured whenever a prompt changes | Vitest with saved examples |
| Integration tests | API routes with the Firestore emulator; Gemini, OpenRouteService, Open-Meteo, Gmail, and Calendar are mocked | Supertest, msw |
| Scenario simulations | Cold snap, truck breakdown, routing service outage, driver overtime, duplicate email | Simulator with fixed seeds |
| Performance tests | Planner time for 8 trucks and 30 stops, then larger sizes | Benchmark script |
| End-to-end test | Paste an order, plan, approve, and check the email and the calendar event | Playwright |

**Targets**

| Measure | Target |
| --- | --- |
| Order field accuracy on the golden set | At least 90 percent |
| Constraint violations in produced plans | 0 |
| Planning time for 8 trucks and 30 stops | Under 30 seconds |
| Predicted days left versus simulated truth | Within 1 day on average |
| Duplicate emails or orders after retries | 0 |
| Planner distance compared with a nearest-neighbor baseline | Lower (the real number will be reported after testing) |

## 24. Observability and Operations

- **Logs.** Structured JSON logs from `pino`, each with a request id, a job id when relevant, and a masked user id. Logs go to Cloud Logging.
- **Metrics.** The app records planner run time and objective value, AI latency, retries and failures, approval and edit rates, and job success. Alerts are created from log-based metrics for failed jobs and for repeated AI errors.
- **Health.** `/healthz` (the process is up) and `/readyz` (Firestore is reachable) endpoints.
- **Errors.** One Express error handler returns a clear JSON error and logs the details. Unhandled errors are logged, and the server shuts down cleanly.
- **Audit trail.** The audit log is separate from technical logs and stores who or what did each action and why. The Manager can search it in the app.
- **Job history.** A screen shows each job run, its steps, and any failure.

## 25. Deployment and CI/CD

- **Repository.** One monorepo with `apps/web`, `apps/api`, and `packages/shared`, all in TypeScript.
- **API.** A multi-stage Docker image (Node 20 slim) on Cloud Run: minimum 0 instances, maximum 3, 512 MB memory, 1 CPU, and a 300-second request timeout.
- **Web.** Firebase Hosting for the React build, with a rewrite from `/api` to Cloud Run so the browser sees one origin.
- **CI.** GitHub Actions runs lint, type check, tests, and build on every push, and deploys when code reaches the main branch.
- **Environments.** Local development uses Firebase emulators and mock services. The demo environment uses the real free-tier services.
- **Demo data.** A seed script with a fixed random seed creates the company: about 8 trucks (owned, leased, rented), 30 sites around one city, drivers, 60 days of tank history, and a repair history. A simulator command can start a cold snap or a breakdown.
- **Backup hosting.** If Google Cloud needs billing in my region, the same Docker image runs on Render or Fly with `node-cron` instead of Cloud Scheduler.
- **Documentation.** The README covers setup, environment variables (`.env.example`), commands, and how to run the demo scenarios.

## 26. Implementation Plan

| Phase | Work | Done when |
| --- | --- | --- |
| 1. Foundation | Repository, Express project, Firestore models, fake data, login, data simulator | A user can sign in and see seeded trucks, customers, and tanks |
| 2. Order to routes | Order reading, route planner, constraint checker, map, approval screen, emails and calendar | A pasted order becomes an approved plan with a sent email and a calendar event |
| 3. Predictive refill | Tank forecast with weather, daily scheduled job, urgent alerts | The daily job creates draft orders for tanks that will run low |
| 4. Fleet cost | Truck costs, invoice reading, repair, rent, or reassign comparison | A breakdown shows three options with totals and a recommendation |
| 5. Driver pay | Weekly pay calculation, flags, CSV export, driver emails | The weekly job creates a pay draft that a manager can approve |
| 6. Finish | Testing, audit log screen, README, deploy to Cloud Run, record the video | All demo scenarios run from the live app |

The phases are in order of importance. Phase 2 is the core of the product, so it is built first and tested the most.

## 27. Demo Plan (Video)

1. Explain the problem and my thinking. Show the dashboard with the fleet on the map.
2. Paste a messy customer email and see it become a structured order.
3. Run the planner. Routes appear on the map with the reason and cost. Approve with one click and show the email and the calendar event.
4. Run the daily job. A cold forecast shows customers who will run out soon, and the agent creates their orders.
5. Simulate a truck breakdown. The agent compares repair, rent, and reassign, and recommends one. Approve and show the rental email.
6. Run the weekly job. Show driver pay, a flagged problem, and the CSV file.
7. Short code walkthrough of the frontend and the backend.

## 28. Success Criteria

- A pasted order becomes a checked order in under 10 seconds, with about 90 percent correct fields on sample emails.
- A full-day plan for about 8 trucks and 30 stops is ready in under 30 seconds.
- No plan ever breaks the capacity or driver-hour rules.
- Predicted run-out dates are within one day on the demo data.
- Cost per mile and per delivery is shown for every truck, owned or rented.
- Driver pay is calculated correctly and unusual cases are flagged.
- The whole system runs on free tiers.

## 29. Assumptions and Limitations

- Truck GPS, tank sensors, and payroll data are simulated, because real systems are paid.
- The MVP has one company and one depot.
- Driver hour rules are a simplified, configurable model based on US FMCSA rules. Other countries need their own rules.
- The custom planner finds good routes, not proven best routes. The checker guarantees that a plan is valid, not that it is optimal.
- TankerPilot prepares payroll data only. Taxes, deductions, and legal payroll rules differ by country and are outside this project.
- AI output can be wrong. That is why every output is checked by code and every outside action needs approval.
- Free-tier limits can change, so I will verify them when I build.

## 30. Future Work

- Re-plan routes that are already running when a truck is late or broken.
- Driver hours and license or inspection expiry alerts.
- Chat assistant and daily briefing email.
- More than one fuel depot, with stock for each fuel type.
- Real truck tracking and tank sensors to replace the simulator.
- More companies on one system (multi-tenant).

## 31. Glossary

| Term | Meaning |
| --- | --- |
| Dispatcher | The person who plans and manages daily deliveries |
| Tanker | A truck that carries liquid fuel in one or more compartments |
| Compartment | A separate tank section inside a truck. Each one carries one product at a time |
| Depot | The place where trucks load fuel |
| Site | A customer location where fuel is delivered |
| Reserve | The fuel level that a tank should never go below |
| Heating degree days (HDD) | How far the day's average temperature is below 65 F (18.3 C). More HDD means more heating fuel use |
| Route planner | The code that decides which truck serves which stop and in what order |
| 2-opt | A simple way to improve a route by reversing a part of it when that makes it shorter |
| Time window | The hours during which a customer can receive a delivery |
| Idempotency key | A unique key that makes sure repeating an action does not create a duplicate |
| Audit log | The permanent record of who or what did each action, and why |
| Optimistic locking | A version number that stops two people from overwriting each other's changes |
| Prompt injection | An attack where text given to the AI tries to change its instructions |
| Confidence | How sure the AI or the system is about a value |
| Autonomy level | How much the agent may do without approval: suggest only, approve then act, or auto-act |
| OIDC token | A signed token that proves a request really comes from Cloud Scheduler |
| Zod | A TypeScript library that checks that data has the expected shape |
| Firestore | Google's cloud database used for all data |
| Cloud Run | Google's service that runs the backend and scales it automatically |
| Cloud Scheduler | Google's service that starts the daily and weekly jobs |
| FMCSA | The US agency whose driver hour rules are used as the default model |
