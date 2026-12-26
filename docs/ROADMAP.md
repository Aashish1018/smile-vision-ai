# SmileOS: the plan

> **Try on your next smile.** Take a photo and see treatments on your own face, the way Lenskart does it with frames.
> Each one shows its price, how long it takes and your score out of 10. A dentist then says what's realistic.

What was built before this is in [`history/`](history/): the [rebuild](history/2026-rebuild-log.md), and
[an earlier plan](history/2026-record-plan.md) that this one replaces.

## Where there's room

[SmileView][smileview], [makeO][makeo] and [Banuba][banuba] already show people a nicer smile. None of the pages we read
mentions a price beside it, the months in between, or a score.

## Steps, one pull request each

- [x] **1. Everything so far, online.** The new landing page and app, on Vercel
- [x] **2. Landing page fixes.** Bigger menu and logo, the hero text higher, two new lines
- [x] **3. Example mouths.** Three made-up people with our own 3D teeth, so every page works online without a server
- [x] **4. Try-on from a photo.** Your own teeth, cleaned, straight and whiter, as you scroll from today to ideal. Each with
  its price. A dim room or an old camera is fine, and the photo stays on your phone
- [ ] **4b. Three photos.** From the front and from both sides, with help to take them, and what they show of how the jaw
  lines up. What can't be seen is "not seen"
- [x] **4c. Teeth that really move.** High canines come down, gaps close, hidden teeth come out, in both rows. From a photo of
  only a mouth, too
- [ ] **4d. Metal braces** on your own teeth
- [x] **5. A score out of 10.** For now and for after, with stricter rules, and a list where ticking treatments adds up the
  score and the price
- [x] **6. Six safety gaps closed.** See below
- [ ] **7. The other looks.** Edges evened out, chip fixed, veneers, aligners, ceramic braces. Two side by side, favourites.
  (Veneers can be painted by AI already)
- [ ] **8. Slide through time.** Braces go on, teeth move, braces come off, the cost adds up. Then 15 years of upkeep
- [ ] **9. A live mirror** to talk and laugh in
- [ ] **10. Is it worth it?** Cost per month, a budget slider, the friend test, the big day
- [ ] **11. Jaw lab.** Push the 3D jaw out of line, then watch what puts it right. Needs a library article on bites
- [ ] **12. Lines on your photo.** Midline, eyes, smile and chin in millimetres. Even it out. Two halves
- [ ] **13. The jaw becomes yours.** Your colour, gaps and tilt, on every page
- [ ] **14. The dentist's version and the smile card**
- [ ] **15. A tooth finder** trained on pictures that the 3D jaw takes of itself, with its results on the metrics page
- [ ] **16. A try-on scene on the landing page**, new hero words, and a README with a moving picture

For clinics and for everybody (see [who gets what](#who-gets-what)):

- [ ] **17. Smile stories.** Short posts about people in public life who fixed their teeth, or proudly didn't. Facts with
  sources, photos with a free licence, nothing edited
- [ ] **18. Clinics join.** A profile with a dental council number and their own price list, which they can change any day.
  Only clinics that joined are recommended
- [ ] **19. Ask once, clinics answer.** You post a look, an area and a budget, without a name or photo. Clinics answer with
  a price and a date. You pick one, and only then does it get your photo and contact. You can take that back
- [ ] **20. The clinic's view of its area.** What people nearby try on, where a price stands and which hours are empty. One
  page about each visitor before the visit. And for everybody: what a smile costs in Mumbai
- [ ] **21. Trust.** A blind second opinion from two more dentists. The bill next to the price you were shown, which counts
  in public. The result next to the picture that the dentist stamped, which stays between the two of you

## How the try-on works

The phone finds the mouth with [MediaPipe][mediapipe], or looks at all of the photo if there's no face in it, and a small network
outlines every tooth. Then it recolours the person's own teeth (cleaned, whiter) or moves them (straight). For what isn't in the
photo, such as veneers, our 3D teeth will be drawn at the same angle and in the same light. **The photo stays on the phone
unless you press the button that sends it.**

An AI-generated picture looks more like a real photograph. But it makes teeth up, and it needs the photo on a server. Ours
looks like a very good filter, and every part of it can be explained ([decision](adr/0006-a-try-on-changes-your-own-teeth.md)).
Whoever wants the other kind can press for it: a picture model paints the teeth, with your own key and for about ₹4, and our
code checks that nothing else changed ([decision](adr/0010-a-model-paints-only-when-you-press.md)).

## The score

10 means that nobody would notice anything, not perfect symmetry. In studies, laypeople noticed a tilted smile
[from 4°][tilt], an off-centre chin [from 4 mm][chin], and off-centre front teeth from [1 mm][midline1] or
[3 mm][midline3], depending on the study.

Each part of the smile (colour, alignment, spacing, shape, gums) starts at 10 and loses the points of its worst note, so
the same crookedness never counts twice. The whole score loses what all its parts lost. The points are our own judgement:
crooked teeth and missing ones cost the most. `vision/scoring.py` has the table. A treatment gives back only what it can
change (`leaves` in `catalog.yaml`): a cleaning takes stains off but not the tooth's own colour.

Not measured yet: the tilt of a smile, the chin and the middle line. They come with the photos from three sides (4b).

## Who gets what

| Who | Today | With SmileOS |
|---|---|---|
| **Patient** | One opinion, one price, and a leap of faith | Sees it first, on their own face. Knows the price, the time and what can't be undone. Shares nothing until they say so |
| **Dentist** | Pays for adverts, and explains the same thing ten times a day | Meets people who already know what they want and what it costs. Stamps what's realistic |
| **Clinic** | Empty chairs, and no idea what people nearby want | An open price list that competes, requests from people nearby, and proof that its prices hold |
| **Dental lab** | A paper form that says "A2, natural" | The look that the patient and the dentist agreed on |
| **Everybody** | Fear and guesswork | Two minutes of brushing together, and honest answers with sources |

## What clinics may and may not do

India's [ethics rules for dentists][ethics] (2014) decide most of the design. This is our reading of them, not legal
advice, and a lawyer should check it before a real clinic joins.

| The rules say | So SmileOS |
|---|---|
| Factual websites are fine, and "can also carry details of treatment facilities available and the fees for the same. This will in fact help patients to make informed choices through a transparent system" (8.2.9) | Shows every clinic's price list, side by side |
| No "commission or bonus in consideration of or return for the referring, recommending or procuring of any patient" (8.6.1) | Never charges for a patient, and never ranks a clinic by what it pays |
| No "claim vouchers" (8.1.2), and no advertisements that "promise inducements, rebates and false benefits" (8.1.3) | Has prices, never "50% off". A clinic competes by changing its price |
| "Any claim to superiority or special skills over others" is unethical (8.2.8) | Has no "best dentist" badge and no stars |
| No boasting "of cases, operations, cures" (8.2) | Shows no clinic's before and after pictures |
| "Announce his fees before rendering service" (3.8), and justify any later increase (5.7.1) | Keeps the price you were shown, and compares the bill with it |
| Show the registration number (3.4.1) | Shows it on every profile |

## Six safety gaps, closed

Each has a test in `services/api/tests/test_safety_laws.py` that failed before its fix.

| # | What used to happen | What happens now |
|---|---|---|
| 1 | An edited plan skipped validation. A possible-lesion case was edited to eight uncited veneers with the summary "You have oral cancer", and was approved | An edit follows the draft's rules: same menu, sources, order and wording. A step that the dentist adds gets its source from our library |
| 2 | Any MCP client could approve a care plan as "the dentist" | The approval tool is gone, and the review service refuses any agent. HTTP mode has no sign-in, so it is pinned to the local machine |
| 3 | The vision model's own text reached the patient without the wording filter | Every text field of a scan and a plan is reworded, and stays within its length limit |
| 4 | A possible-lesion scan still got a whitening preview and a score | An escalated scan has no preview, score, share link or price, on any page |
| 5 | Only the latest chat question was stripped of personal details | Earlier turns are stripped too |
| 6 | A treatment missing from a clinic's price sheet silently dropped out of the total | It is listed as "Price not listed", and the total says it is incomplete |

One limit is deliberate: an edit can only use treatments that match something noted in the photo.

## Before any real patient uses it

- **Sign-in.** Anyone can open the clinic side today, so no real photo may be sent to a server of ours. The online try-on
  sends nothing.
- **It would probably be regulated.** FDA guidance from January 2026 leaves software that analyses a medical image to
  produce findings [as a device][fda], and India's regulator [finalised its own software guidance in 2026][cdsco].
  Calling it "screening" does not settle this.
- **Privacy duties have a date.** India's data protection rules bring consent notices, breach reporting, erasure and
  children's data duties into force in [May 2027][dpdp].
- **Clinical content needs a clinician.** How long things last, what can't be undone and when to send someone to a
  dentist are the repository's own summaries until a dentist signs them.

## Known gaps in what's built

- Small free models can't screen a photo: 0 to 30% noticed on made-up people (`evals/run.py --suite photos`, results in the
  README). A larger model has to be measured before anybody relies on what the screening says.
- The screening prompt never says whose left and right it means. `vision/teeth.py` assumes the patient's own, so a
  mirrored answer lands on the wrong side of the map. Two other wordings were tried on 26 December 2026. They settled
  nothing, because neither small model got a side right with any of them, so the prompt is unchanged until a larger model is measured.

[smileview]: https://www.invisalign.eu/smile-view
[makeo]: https://makeo.app/blog/ai-in-healthcare/ai-in-skin-and-orthodontics
[banuba]: https://www.banuba.com/blog/patients-try-on-a-new-smile-before-they-decide
[mediapipe]: https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker
[tilt]: https://pmc.ncbi.nlm.nih.gov/articles/PMC9013076
[chin]: https://pmc.ncbi.nlm.nih.gov/articles/PMC7603600/
[midline1]: https://pmc.ncbi.nlm.nih.gov/articles/PMC5278933/
[midline3]: https://pubmed.ncbi.nlm.nih.gov/40405774/
[ethics]: https://tndentalcouncil.com/source/dentists_code_of_ethics_regulations_2014.pdf
[fda]: https://www.dlapiper.com/en-am/insights/publications/2026/01/fda-updates-its-clinical-decision-support-and-general-wellness-guidances-key-points
[cdsco]: https://www.emergobyul.com/news/india-cdsco-finalizes-guidance-medical-device-software
[dpdp]: https://www.taxmann.com/post/blog/analysis-indias-dpdp-act-and-rules/
