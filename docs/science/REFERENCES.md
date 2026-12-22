# Research registry and accuracy limits

The executable registry in supabase/functions/_shared/evidence.ts is the source for both the offline reading list and retrieval in the shared provider request. Each topic expression matches the current question. At most three scoped summaries enter the prompt. App links use known PubMed IDs. The output filter rejects URL and common citation patterns. This cannot prevent every unsupported claim. Related reading is contextual and does not certify generated advice.

| Publication | Identifier and date | Scope |
|---|---|---|
| [Frija-Masson et al.](https://pubmed.ncbi.nlm.nih.gov/33929337/) | 10.2196/22487 · April 2021 | Three smart scales compared with DXA. Avoid inferring individual tissue changes or diagnostic status from estimates. |
| [Kyle et al.](https://pubmed.ncbi.nlm.nih.gov/15380917/) | 10.1016/j.clnu.2004.06.004 · October 2004 | Impedance methodology and assumptions. Does not calibrate a consumer scale. |
| [Mifflin et al.](https://pubmed.ncbi.nlm.nih.gov/2305711/) | 10.1093/ajcn/51.2.241 · February 1990 | Resting energy prediction in healthy adults. Activity, rounding and goal adjustments are separate rules. |
| [Bull et al.](https://pubmed.ncbi.nlm.nih.gov/33239350/) | 10.1136/bjsports-2020-102955 · December 2020 | WHO population physical activity guidance. Individual needs vary. |
| [Currier et al.](https://pubmed.ncbi.nlm.nih.gov/37414459/) | 10.1136/bjsports-2023-106807 · September 2023 | Resistance training in healthy adults. Does not prescribe a tube load. |
| [Morton et al.](https://pubmed.ncbi.nlm.nih.gov/28698222/) | 10.1136/bjsports-2017-097608 · March 2018 issue | Protein supplementation during resistance training in healthy adults. Avoid extrapolation to kidney disease. |

Bibliographic records and scope checked using PubMed records and indexed abstracts. Tests pin the records against accidental edits. They do not detect future corrections or retractions. Before promotion require independent review of eligibility, contraindications, citations and every user-facing medical claim. Recheck sources when guidance changes. The existing age/grip and impact rules are heuristics. This project has no clinical validation.

## Food databases · 23 December 2026

Food → Log → Add food → Database offers the [USDA SR Legacy dataset](https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip). The April 2018 edition has 7,793 rows. Run python scripts/import-usda.py followed by the downloaded ZIP path to regenerate the bundled offline data. The importer checks the exact release digest. IDs 1008, 1003, 1005, 1004 and 1079 are energy in kcal, protein, carbohydrate by difference, fat and dietary fibre in grams per 100 edible grams. Missing fibre remains unknown. This is one historical release, excluding the ongoing branded food feed.

The existing planner catalogue has two independently linked source matches, [banana 173944](https://fdc.nal.usda.gov/food-details/173944/nutrients) and [long-grain white rice, dry and unenriched 169756](https://fdc.nal.usda.gov/food-details/169756/nutrients). Dry and cooked weights are not interchangeable. Other original planner records remain estimates. Do not redistribute the prior IFCT transcription without clearing the [publisher’s product-use terms](https://www.nin.res.in/ebooks/IFCT2017_16122024.pdf#page=3).

For Indian recipes, select INDB. The app links to [Anuvaad’s original Indian Nutrient Databank](https://www.anuvaad.org.in/indian-nutrient-databank/) and accepts the unmodified 2024.11 workbook locally. Its SHA-256 is checked before unpacking. Only the name, code and selected per-100 g columns are cached. Use Remove local INDB table to remove them. The workbook is not bundled. Methodology [Vijayakumar et al., 2024](https://www.sciencedirect.com/science/article/pii/S2475299124017244). The 1,014 recipe values represent standard preparations.

Both databases are available for manual logging only. They require portion confirmation and do not automatically enter the allergy-filtered planner. Verified dietary classifications and ingredient annotations are needed for that. A confirmed portion is still an estimate.

For validation, collect consented, de-identified reports across manufacturers, languages, layout types and lighting. Freeze an unseen test set with two independent reviewers. Track missed fields, incorrect values, wrong units and dates, abstentions, false matches and correction rates separately. Report denominators and uncertainty per device. Assess weight accuracy and body composition against appropriate independent comparators separately from transcription. No percentage accuracy target is established by the current fixtures.
