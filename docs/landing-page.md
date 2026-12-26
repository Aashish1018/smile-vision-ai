# The landing page

One see-through jaw stays on screen for the whole page, and every section makes it do something: open, flatten
into a map, chomp, let you fly inside, turn into a bar chart, show its X-ray. All of it is code: the jaw in
`apps/web/src/jaw/`, which the app's own screens use too, and the page in `apps/web/src/landing/`. There is no 3D
model file, no video and no template behind it.

- [How it works](#how-it-works)
- [Rules that keep it fast and honest](#rules-that-keep-it-fast-and-honest)
- [Other products, and where they stop](#other-products-and-where-they-stop)
- [Where the Mumbai prices come from](#where-the-mumbai-prices-come-from)

## How it works

| Part | Where | What it does |
|---|---|---|
| Teeth | `jaw/anatomy.ts`, `jaw/three/geometry.ts` | 28 teeth, each grown in the browser from a description of its crown, cusps and roots, then set along two arches |
| Gums | `scripts/bake-gums.ts` | A ridge, a cuff around every tooth and a ribbed palate, melted into one volume and saved as two small meshes (`pnpm bake:gums`) |
| Jaw | `jaw/three/JawModel.ts`, `jaw/three/materials.ts` | Hinge, bite, wobble, picking a tooth, and shaders for porcelain, see-through gum, flat map and X-ray |
| Poses | `landing/director.ts` | A list of poses by section. The same scroll position always gives the same pose, so scrolling back plays it backwards |
| Scene | `landing/stage/` | One canvas fixed behind the page: jaw, lighting, holograms, dental mirror, chart pillars |
| Words | `landing/chapters/`, `landing/ui/`, `landing/landing.css` | Ordinary HTML in front of the canvas, so it can be read, selected, searched and tabbed through |
| Labels on teeth | `jaw/anchors.ts` | HTML that follows a point in the 3D scene |
| Sound | `jaw/sound.ts` | Synthesised in the browser and off until switched on. Teeth play a scale |

**Who gets what.** Live 3D needs a graphics card. Browsers that would draw it on the processor get still pictures
instead, and so does any machine that stays below 14 frames a second for five seconds. With "reduce motion" set, the
jaw moves from pose to pose without travelling. Add `?3d=on` or `?3d=off` to the address to force either one.

**After changing how the jaw looks,** run `pnpm dev` in one terminal and `pnpm stills` in another, on a computer with
a graphics card. That remakes the still pictures and the link-preview image.

**When you host it,** build with `VITE_SITE_URL=https://your.site`. Link previews need the full address.

## Rules that keep it fast and honest

- **Words first.** Nothing the page loads at the start may import `three` as a value (types are fine), or the whole
  3D engine lands in the first download.
- **Nothing from other sites.** Fonts, meshes and pictures are all served from here. A test in `e2e/landing.spec.ts`
  fails if the page asks another site for anything, and the security policy in `nginx.conf.template` blocks it.
- **No `backdrop-filter`.** Blurring a moving canvas behind HTML is the quickest way to lose smooth scrolling.
- **No white text on the pink.** It is too faint to read. Text is dark plum.
- **Prices match the API.** `landing/data/prices.test.ts` fails if the page and `services/api/knowledge/catalog.yaml` differ.
- **Examples say so.** The mouth map and the care plan are labelled as examples, and the clinic's calculator only does
  arithmetic on the visitor's own numbers (`landing/data/chair.ts`).

Measured on 25 December 2026:

| | |
|---|---|
| First download, before the words show | 156 KB of code and styles, 71 KB of font (compressed) |
| 3D, loaded behind the words | 268 KB of code, 569 KB of gum meshes (compressed) |
| Graphics time per frame at 1920 × 950 | 1.4 ms (holograms) to 8.6 ms (inside the mouth), of the 16.7 ms that 60 frames a second allows |

Graphics time was measured in Chromium on a laptop's integrated AMD Radeon graphics. The page was also checked in
Firefox.

## Other products, and where they stop

The page asks every kind of product the same five questions. These are the names behind the answers: six public home pages, read on 24
and 25 December 2026. Only the text of those pages was read. No product was tried, so "doesn't say" means the page
doesn't say it, not that the product can't do it.

| | Speaks to | Says how sure its AI is | Says what happens if it looks serious | Shows treatment prices | A dentist looks at the plan |
|---|---|---|---|---|---|
| [Overjet](https://www.overjet.com/) | Clinics and insurers | No | No | No | Yes, dentists use it |
| [Pearl](https://hellopearl.com/) | Clinics | No | No | No | Yes, dentists use it |
| [Videa](https://www.videa.ai/) | Clinics | No | No | No | Yes, dentists use it |
| [DentalMonitoring](https://dentalmonitoring.com/smilemate/) | Orthodontists | No | No | No | Yes, orthodontists use it |
| [SmileFy](https://www.smilefy.com/) | Dentists | No | No | No | Yes, dentists use it |
| [DentalQuoteCheck](https://www.dentalquotecheck.com/) | Patients | No photo to read | Price tool only | Yes, without naming the source | Not mentioned |
| **SmileOS** | Patients, then their dentist | On every finding | A fixed rule stops the plan and sends the patient in | From the clinic's own sheet | Yes, nothing is final before one approves it |

What each one leaves open:

- **The patient is what's being sold.** Videa's page says "When patients see what you see, they say yes to care."
  Pearl's promises "30% more treatment acceptance". SmileOS proposes the least invasive option first and shows the
  source for every step.
- **Trying it comes with a contact form.** Overjet's free try takes an X-ray, and its form also asks for a name,
  company, email and phone number. SmileOS asks for a photo and a clinic, nothing else.
- **A simulation isn't a plan.** SmileFy shows a new smile and says "YOU make the clinical decisions." It costs $129 to
  $499 a month, and API access starts at $2,500 a month ([prices](https://www.smilefy.com/pricing)). SmileOS drafts
  steps, order, sources and cost, then waits for the dentist.
- **"Fair" needs a source.** DentalQuoteCheck's price ranges are "based on publicly available data", with no source
  named. SmileOS reads one clinic's price sheet and says so.

What the big ones have and SmileOS doesn't: customers, regulatory clearances and clinical studies. SmileOS is a
portfolio project and says so.

For the 3D, the closest thing found was a [$49 clinic template](https://21st.dev/@hyperiux/templates/oris-dental-modern-dental-clinic-template)
with one interactive tooth.

Not covered: Kells (its site didn't load) and DentalMonitoring's SmileMate, whose address leads to the company's home
page.

## Where the Mumbai prices come from

The two demo clinics in `services/api/knowledge/catalog.yaml` are placeholders, not real businesses. Where a Mumbai
clinic publishes prices, the cheapest and the dearest kind follow them. Each treatment comes in kinds, such as a metal or a
zirconia crown, and no range is wider than a fifth, because "₹60,000 to ₹2,50,000" helps nobody. **Everything not in this
table is an estimate:** the names of the kinds, the steps in between, the Bandra clinic's dearer kinds, home whitening,
specialist referral, the ₹500 examination and the Bandra clinic's deep cleaning.

| Treatment | Clove Dental, Mumbai | Dazzle Dental, Mumbai |
|---|---|---|
| Composite bonding, per tooth | [₹5,000 to ₹8,000](https://clovedental.in/cost/dental-veneers-cost/mumbai) (as composite veneers) | [from ₹10,000](https://www.dazzle.dental/blog/veneers-vs-resin-composite-bonding-right-option-for-smile-makeover) |
| Porcelain veneer, per tooth | [from ₹11,600](https://clovedental.in/cost/dental-veneers-cost/mumbai) | [from ₹15,000](https://www.dazzle.dental/blog/veneers-cost-india-2026) (e.max) |
| Clear aligners, per course | [from ₹60,000](https://clovedental.in/cost/aligners-cost/mumbai) (Invisalign from ₹99,000) | from ₹75,000 |
| Braces | [₹30,000 to ₹96,000](https://clovedental.in/cost/teeth-braces-cost/mumbai) | from ₹75,000 |
| Cleaning | [₹1,799 to ₹3,300](https://clovedental.in/cost/teeth-cleaning-cost/mumbai), deep from ₹3,200 | from ₹2,500 |
| Whitening | not published | from ₹12,000 |
| Filling | [₹1,100 to ₹2,700](https://clovedental.in/cost/dental-filling-cost/mumbai) | from ₹2,500 |
| Root canal | [₹5,500 to ₹12,500](https://clovedental.in/cost/root-canal-treatment-cost/mumbai) | from ₹7,000 |
| Crown | [₹3,300 to ₹13,000](https://clovedental.in/cost/dental-crown-cost/mumbai) by material | from ₹15,000 |
| Bridge, per tooth | [₹6,600 to ₹17,800](https://clovedental.in/cost/dental-bridges-cost/mumbai) by material | from ₹15,000 |
| Implant with crown | [₹33,000 to ₹64,000](https://clovedental.in/cost/dental-implant-cost/mumbai) | from ₹45,000 |
| Consultation | not published | ₹1,000 |

Read on 25 December 2026. Dazzle prices without their own link are on [its home page](https://www.dazzle.dental/).
Clove's site refused a second, automated check later that day, so open its pages yourself before relying on them.
Prices change, and a clinic using SmileOS for real would load its own sheet.
