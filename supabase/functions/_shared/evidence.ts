// Source text is curated in code. Retrieval never copies report or chat text into this registry.
export const evidence = [
  {
    topic: /scale|body fat|body composition|lean mass|metabolic age|visceral|impedance/i,
    author: 'Frija-Masson et al.',
    date: '2021-04',
    pmid: '33929337',
    doi: '10.2196/22487',
    study: 'Accuracy of Smart Scales on Weight and Body Composition',
    claim:
      'Three consumer scales performed better for weight than body composition against DXA. Results cannot establish accuracy for another device.',
  },
  {
    topic: /impedance|hydration|body water|scale|fat.free/i,
    author: 'Kyle et al.',
    date: '2004-10',
    pmid: '15380917',
    doi: '10.1016/j.clnu.2004.06.004',
    study: 'Bioelectrical impedance analysis, part I',
    claim:
      'Impedance estimates depend on assumptions about hydration and population. Compare readings under similar conditions.',
  },
  {
    topic: /energy|calorie|bmr|metaboli|kcal/i,
    author: 'Mifflin et al.',
    date: '1990-02',
    pmid: '2305711',
    doi: '10.1093/ajcn/51.2.241',
    study: 'A new predictive equation for resting energy expenditure in healthy individuals',
    claim:
      'The equation estimates resting energy for healthy adults aged 19–78 in the study. Daily activity factors and goal adjustments are separate app assumptions.',
  },
  {
    topic: /workout|walking|exercise|activity|cardio|aerobic|strength/i,
    author: 'Bull et al.',
    date: '2020-12',
    pmid: '33239350',
    doi: '10.1136/bjsports-2020-102955',
    study: 'WHO 2020 guidelines on physical activity and sedentary behaviour',
    claim:
      'General adult weekly guidance includes 150–300 minutes of moderate aerobic activity and strengthening on at least two days. Adapt to ability.',
  },
  {
    topic: /resistance|strength|muscle|lifting|reps|sets|hypertrophy|tube/i,
    author: 'Currier et al.',
    date: '2023-09',
    pmid: '37414459',
    doi: '10.1136/bjsports-2023-106807',
    study: 'Resistance training prescription for muscle strength and hypertrophy in healthy adults',
    claim:
      'Multiple resistance training prescriptions improved strength and muscle size in healthy adults. This review does not validate an individual tube rating or load.',
  },
  {
    topic: /protein|muscle gain|supplement/i,
    author: 'Morton et al.',
    date: '2018-03',
    pmid: '28698222',
    doi: '10.1136/bjsports-2017-097608',
    study: 'Protein supplementation and resistance exercise gains',
    claim:
      'In healthy adults training with resistance, extra protein had diminishing returns for fat-free mass. Do not extrapolate to kidney disease or use as a prescription.',
  },
]
export function retrieve(question: string) {
  return evidence.filter((row) => row.topic.test(question)).slice(0, 3)
}
