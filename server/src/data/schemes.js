// Phase T: government schemes for the scheme finder. Only schemes with an official link (a
// government site or its official agency), each checked live on 2026-11-26 and re-checked every
// week by the 'scheme-links' job; a scheme whose link stops answering is hidden. The matching is a
// first filter from a few questions, never a promise: every card says to confirm on the official
// site, because amounts and rules change.
//
// answers: { state, area: rural|urban, age, gender: female|male|other, occupation, income:
//   lt1|1to3|3to6|6to9|gt9 (family, ₹ lakh a year), category: general|obc|sc|st, disability,
//   widow, daughterUnder10, pregnant, ownsHouse (a pucca house), taxPayer, bankAccount }
// occupation: farmer | student | business | vendor | artisan | worker | salaried | unemployed |
//   homemaker | retired

const low = (a) => ['lt1', '1to3'].includes(a.income);
const between = (a, lo, hi) => a.age >= lo && a.age <= hi;
const WB = 'West Bengal';

export const SCHEMES = [
  // ---- Central: farmers
  { id: 'pm-kisan', name: 'PM-KISAN', level: 'central', ministry: 'Ministry of Agriculture & Farmers Welfare', link: 'https://pmkisan.gov.in/',
    benefit: '₹6,000 a year paid to land-holding farmer families in three instalments, straight to the bank account.',
    check: (a) => a.occupation === 'farmer' && !a.taxPayer && 'You farm, and income-tax payers are not eligible.' },
  { id: 'pmfby', name: 'Pradhan Mantri Fasal Bima Yojana (crop insurance)', level: 'central', ministry: 'Ministry of Agriculture & Farmers Welfare', link: 'https://pmfby.gov.in/',
    benefit: 'Low-premium insurance for your crops against drought, flood, pests and other natural losses.',
    check: (a) => a.occupation === 'farmer' && 'You grow crops.' },
  { id: 'soil-health', name: 'Soil Health Card', level: 'central', ministry: 'Ministry of Agriculture & Farmers Welfare', link: 'https://soilhealth.dac.gov.in/',
    benefit: 'A free soil test of your field, with the nutrients and fertiliser doses it needs.',
    check: (a) => a.occupation === 'farmer' && 'You farm.' },

  // ---- Central: health, housing, gas
  { id: 'pm-jay', name: 'Ayushman Bharat PM-JAY', level: 'central', ministry: 'National Health Authority', link: 'https://nha.gov.in/PM-JAY', also: 'https://beneficiary.nha.gov.in/',
    benefit: 'Free hospital treatment up to ₹5 lakh a family per year at listed hospitals. Everyone aged 70 or more is covered whatever their income.',
    check: (a) => (a.age >= 70 && 'You are 70 or older: senior citizens are covered whatever their income.') || (low(a) && 'Families with a low income are often on the eligibility list; check your name on the beneficiary site.') },
  { id: 'pmay-g', name: 'PM Awas Yojana – Gramin', level: 'central', ministry: 'Ministry of Rural Development', link: 'https://pmayg.dord.gov.in/',
    benefit: 'Help to build a pucca house for rural families who are homeless or live in a kutcha house.',
    check: (a) => a.area === 'rural' && !a.ownsHouse && low(a) && 'You live in a village without a pucca house, on a low income.' },
  { id: 'pmay-u', name: 'PM Awas Yojana – Urban 2.0', level: 'central', ministry: 'Ministry of Housing & Urban Affairs', link: 'https://pmay-urban.gov.in/',
    benefit: 'Help to build, buy or rent a house in a town or city for families with an income up to ₹9 lakh a year who have no pucca house.',
    check: (a) => a.area === 'urban' && !a.ownsHouse && a.income !== 'gt9' && 'You live in a town without a pucca house, and your family income is under ₹9 lakh.' },
  { id: 'ujjwala', name: 'PM Ujjwala Yojana', level: 'central', ministry: 'Ministry of Petroleum & Natural Gas', link: 'https://www.pmuy.gov.in/',
    benefit: 'A free LPG connection, in the name of an adult woman, for poor households that do not have one.',
    check: (a) => a.gender === 'female' && a.age >= 18 && low(a) && 'You are an adult woman in a low-income household.' },
  { id: 'surya-ghar', name: 'PM Surya Ghar: Muft Bijli Yojana', level: 'central', ministry: 'Ministry of New & Renewable Energy', link: 'https://pmsuryaghar.gov.in/',
    benefit: 'A subsidy to put solar panels on your own roof, so the house gets free electricity up to a limit.',
    check: (a) => a.ownsHouse && 'You have your own house with a roof.' },

  // ---- Central: insurance, pension, savings, banking
  { id: 'pmjjby', name: 'PM Jeevan Jyoti Bima Yojana (life cover)', level: 'central', ministry: 'Department of Financial Services', link: 'https://jansuraksha.gov.in/',
    benefit: '₹2 lakh life cover for a small yearly premium, through your bank account.',
    check: (a) => between(a, 18, 50) && 'You are between 18 and 50.' },
  { id: 'pmsby', name: 'PM Suraksha Bima Yojana (accident cover)', level: 'central', ministry: 'Department of Financial Services', link: 'https://jansuraksha.gov.in/',
    benefit: '₹2 lakh accident cover (death or full disability) for a very small yearly premium, through your bank account.',
    check: (a) => between(a, 18, 70) && 'You are between 18 and 70.' },
  { id: 'apy', name: 'Atal Pension Yojana', level: 'central', ministry: 'PFRDA', link: 'https://www.pfrda.org.in/',
    benefit: 'A guaranteed monthly pension of ₹1,000 to ₹5,000 from age 60, for small monthly contributions. Income-tax payers cannot join.',
    check: (a) => between(a, 18, 40) && !a.taxPayer && 'You are between 18 and 40 and do not pay income tax.' },
  { id: 'ssy', name: 'Sukanya Samriddhi Yojana', level: 'central', ministry: 'National Savings Institute', link: 'https://www.nsiindia.gov.in/',
    benefit: 'A high-interest, tax-free savings account for a girl under 10, opened by a parent at a post office or bank.',
    check: (a) => a.daughterUnder10 && 'You have a daughter under 10.' },
  { id: 'jan-dhan', name: 'PM Jan Dhan Yojana', level: 'central', ministry: 'Department of Financial Services', link: 'https://pmjdy.gov.in/',
    benefit: 'A zero-balance bank account with a RuPay card and accident cover.',
    check: (a) => !a.bankAccount && a.age >= 10 && 'You do not have a bank account yet.' },

  // ---- Central: work and business
  { id: 'mudra', name: 'PM MUDRA Yojana', level: 'central', ministry: 'Department of Financial Services', link: 'https://www.mudra.org.in/',
    benefit: 'Business loans without collateral for small non-farm businesses (Shishu, Kishore, Tarun), through banks.',
    check: (a) => ['business', 'vendor', 'artisan'].includes(a.occupation) && 'You run or want to start a small business.' },
  { id: 'standup', name: 'Stand-Up India', level: 'central', ministry: 'Department of Financial Services', link: 'https://www.standupmitra.in/',
    benefit: 'Bank loans from ₹10 lakh to ₹1 crore to start a new business, for women and SC/ST entrepreneurs.',
    check: (a) => a.occupation === 'business' && a.age >= 18 && (a.gender === 'female' || ['sc', 'st'].includes(a.category)) && 'You want to start a business and are a woman or from an SC/ST community.' },
  { id: 'svanidhi', name: 'PM SVANidhi', level: 'central', ministry: 'Ministry of Housing & Urban Affairs', link: 'https://pmsvanidhi.mohua.gov.in/',
    benefit: 'Small working-capital loans for street vendors, with an interest subsidy and cashback on digital payments.',
    check: (a) => a.occupation === 'vendor' && 'You are a street vendor.' },
  { id: 'vishwakarma', name: 'PM Vishwakarma', level: 'central', ministry: 'Ministry of MSME', link: 'https://pmvishwakarma.gov.in/',
    benefit: 'Recognition, skill training, a toolkit grant and low-interest loans for traditional artisans and craftspeople (carpenters, potters, tailors, smiths and more).',
    check: (a) => a.occupation === 'artisan' && a.age >= 18 && 'You work in a traditional craft or trade.' },
  { id: 'eshram', name: 'e-Shram card', level: 'central', ministry: 'Ministry of Labour & Employment', link: 'https://eshram.gov.in/',
    benefit: 'Free registration as an unorganised worker, which links you to social-security schemes and accident cover.',
    check: (a) => between(a, 16, 59) && ['worker', 'vendor', 'artisan', 'farmer'].includes(a.occupation) && !a.taxPayer && 'You do unorganised work and are between 16 and 59.' },
  { id: 'pm-internship', name: 'PM Internship Scheme', level: 'central', ministry: 'Ministry of Corporate Affairs', link: 'https://pminternship.mca.gov.in/',
    benefit: 'A 12-month paid internship at a top company, with a monthly stipend, for young people not in full-time study or work.',
    check: (a) => between(a, 21, 24) && a.occupation === 'unemployed' && a.income !== 'gt9' && 'You are 21 to 24 and not in full-time study or a job (family income must be under ₹8 lakh).' },
  { id: 'skill-india', name: 'Skill India Digital (PMKVY training)', level: 'central', ministry: 'Ministry of Skill Development & Entrepreneurship', link: 'https://www.skillindiadigital.gov.in/',
    benefit: 'Free short skill courses with certificates, and help finding work.',
    check: (a) => between(a, 15, 45) && ['student', 'unemployed', 'worker'].includes(a.occupation) && 'You are building skills or looking for work.' },
  { id: 'nsp', name: 'National Scholarship Portal', level: 'central', ministry: 'Ministry of Electronics & IT', link: 'https://scholarships.gov.in/',
    benefit: 'One place to apply for central and many state scholarships (most are for families below an income limit).',
    check: (a) => a.occupation === 'student' && 'You are a student.' },

  // ---- Central: women, elderly, disability
  { id: 'pmmvy', name: 'PM Matru Vandana Yojana', level: 'central', ministry: 'Ministry of Women & Child Development', link: 'https://pmmvy.wcd.gov.in/',
    benefit: 'Cash support for pregnant women and new mothers for the first child (and for a second child if it is a girl).',
    check: (a) => a.gender === 'female' && a.pregnant && 'You are pregnant or a new mother.' },
  { id: 'nsap', name: 'National Social Assistance Programme (pensions)', level: 'central', ministry: 'Ministry of Rural Development', link: 'https://nsap.dord.gov.in/',
    benefit: 'Monthly pensions for elderly people, widows and people with severe disabilities from very poor (BPL) families.',
    check: (a) => a.income === 'lt1' && ((a.age >= 60 && 'You are 60 or older, on a very low income.') || (a.widow && a.age >= 40 && 'You are a widow on a very low income.') || (a.disability && a.age >= 18 && 'You have a disability and a very low income.')) },
  { id: 'udid', name: 'UDID card (disability ID)', level: 'central', ministry: 'Department of Empowerment of Persons with Disabilities', link: 'https://swavlambancard.gov.in/',
    benefit: 'One disability certificate and ID card that works across India for all disability benefits.',
    check: (a) => a.disability && 'You have a disability.' },

  // ---- West Bengal
  { id: 'lakshmir-bhandar', name: 'Lakshmir Bhandar', level: 'state', state: WB, ministry: 'Government of West Bengal', link: 'https://socialsecurity.wb.gov.in/',
    benefit: 'A monthly payment to women of West Bengal aged 25 to 60.',
    check: (a) => a.state === WB && a.gender === 'female' && between(a, 25, 60) && 'You are a woman in West Bengal aged 25 to 60.' },
  { id: 'swasthya-sathi', name: 'Swasthya Sathi', level: 'state', state: WB, ministry: 'Government of West Bengal', link: 'https://swasthyasathi.gov.in/',
    benefit: 'Free hospital treatment up to ₹5 lakh a year for families in West Bengal.',
    check: (a) => a.state === WB && 'You live in West Bengal.' },
  { id: 'krishak-bandhu', name: 'Krishak Bandhu', level: 'state', state: WB, ministry: 'Government of West Bengal', link: 'https://krishakbandhu.net/',
    benefit: 'Yearly money for farmers in West Bengal, and support for the family if a farmer dies.',
    check: (a) => a.state === WB && a.occupation === 'farmer' && 'You farm in West Bengal.' },
  { id: 'wb-scc', name: 'West Bengal Student Credit Card', level: 'state', state: WB, ministry: 'Government of West Bengal', link: 'https://wbscc.wb.gov.in/',
    benefit: 'Education loans for students of West Bengal, at low interest, for school, college and professional courses.',
    check: (a) => a.state === WB && a.occupation === 'student' && a.age <= 40 && 'You are a student in West Bengal.' },
  { id: 'kanyashree', name: 'Kanyashree Prakalpa', level: 'state', state: WB, ministry: 'Government of West Bengal', link: 'https://wbkanyashree.gov.in/',
    benefit: 'A yearly grant and a one-time grant for unmarried girls in West Bengal who stay in education.',
    check: (a) => a.state === WB && a.gender === 'female' && between(a, 13, 19) && a.occupation === 'student' && 'You are a girl in West Bengal who is studying.' },
];

// Always shown at the end: the government's own finder, for schemes not listed here.
export const MORE = { name: 'myScheme (Government of India)', link: 'https://www.myscheme.gov.in/', benefit: 'The government\'s own search for 3,000+ central and state schemes.' };

export const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka',
  'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];
