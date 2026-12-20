import type { AppLanguage, Medicine } from '../types.ts';

interface LocalizedMedInfo {
  enCondition: string;
  hiCondition: string;
  knCondition: string;
  enLimit: string;
  hiLimit: string;
  knLimit: string;
}

const MED_INFO_MAP: Record<string, LocalizedMedInfo> = {
  'dolo 650': {
    enCondition: 'Fever, body pain, and headache',
    hiCondition: 'बुखार, शरीर दर्द और सिरदर्द',
    knCondition: 'ಜ್ವರ, ಮೈಕೈ ನೋವು ಮತ್ತು ತಲೆನೋವು',
    enLimit: 'Do not take more than 4 tablets in one day (keep 6 hours gap)',
    hiLimit: 'एक दिन में 4 गोली से ज़्यादा न लें (6 घंटे का अंतर रखें)',
    knLimit: 'ದಿನಕ್ಕೆ 4 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ (6 ಗಂಟೆ ಅಂತರ ಇರಲಿ)',
  },
  'crocin advance': {
    enCondition: 'Fever, cold aches, and mild headache',
    hiCondition: 'बुखार, सर्दी का दर्द और हल्का सिरदर्द',
    knCondition: 'ಜ್ವರ, ಶೀತ ನೋವು ಮತ್ತು ಸಣ್ಣ ತಲೆನೋವು',
    enLimit: 'Do not take more than 4 tablets in one day',
    hiLimit: 'एक दिन में 4 गोली से ज़्यादा न लें',
    knLimit: 'ದಿನಕ್ಕೆ 4 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ',
  },
  'calpol 500': {
    enCondition: 'Fever, headache, and cold aches',
    hiCondition: 'बुखार, सिरदर्द और सर्दी का दर्द',
    knCondition: 'ಜ್ವರ, ತಲೆನೋವು ಮತ್ತು ಶೀತ ನೋವು',
    enLimit: 'Do not take more than 4 tablets in one day',
    hiLimit: 'एक दिन में 4 गोली से ज़्यादा न लें',
    knLimit: 'ದಿನಕ್ಕೆ 4 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ',
  },
  'brufen 400': {
    enCondition: 'Joint pain, swelling, period pain, and headache',
    hiCondition: 'जोड़ों का दर्द, सूजन, पीरियड्स दर्द और सिरदर्द',
    knCondition: 'ಕೀಲು ನೋವು, ಊತ, ಮುಟ್ಟಿನ ನೋವು ಮತ್ತು ತಲೆನೋವು',
    enLimit: 'Do not take more than 3 tablets a day — always take after food',
    hiLimit: 'दिन में 3 गोली से ज़्यादा न लें — हमेशा खाने के बाद लें',
    knLimit: 'ದಿನಕ್ಕೆ 3 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ಬೇಡ — ಯಾವಾಗಲೂ ಊಟದ ನಂತರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'combiflam': {
    enCondition: 'Fever, toothache, body pain, and swelling',
    hiCondition: 'बुखार, दांत दर्द, शरीर दर्द और सूजन',
    knCondition: 'ಜ್ವರ, ಹಲ್ಲು ನೋವು, ಮೈಕೈ ನೋವು ಮತ್ತು ಊತ',
    enLimit: 'Do not take more than 3 tablets a day — always take after food',
    hiLimit: 'दिन में 3 गोली से ज़्यादा न लें — हमेशा खाने के बाद लें',
    knLimit: 'ದಿನಕ್ಕೆ 3 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ಬೇಡ — ಯಾವಾಗಲೂ ಊಟದ ನಂತರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'voveran': {
    enCondition: 'Strong joint pain, back pain, and swelling',
    hiCondition: 'तेज़ जोड़ों का दर्द, कमर दर्द और सूजन',
    knCondition: 'ತೀವ್ರ ಕೀಲು ನೋವು, ಬೆನ್ನು ನೋವು ಮತ್ತು ಊತ',
    enLimit: 'Do not take more than 2 tablets a day — only with food',
    hiLimit: 'दिन में 2 गोली से ज़्यादा न लें — हमेशा खाने के साथ लें',
    knLimit: 'ದಿನಕ್ಕೆ 2 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ಬೇಡ — ಊಟದ ನಂತರ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'zerodol': {
    enCondition: 'Back pain, toothache, joint pain, and swelling',
    hiCondition: 'कमर दर्द, दांत दर्द, जोड़ों का दर्द और सूजन',
    knCondition: 'ಬೆನ್ನು ನೋವು, ಹಲ್ಲು ನೋವು, ಕೀಲು ನೋವು ಮತ್ತು ಊತ',
    enLimit: 'Do not take more than 2 tablets a day — always after food',
    hiLimit: 'दिन में 2 गोली से ज़्यादा न लें — हमेशा खाने के बाद लें',
    knLimit: 'ದಿನಕ್ಕೆ 2 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ಬೇಡ — ಯಾವಾಗಲೂ ಊಟದ ನಂತರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'naprosyn': {
    enCondition: 'Joint swelling, period pain, and migraine',
    hiCondition: 'जोड़ों की सूजन, पीरियड्स दर्द और माइग्रेन',
    knCondition: 'ಕೀಲು ಊತ, ಮುಟ್ಟಿನ ನೋವು ಮತ್ತು ಮೈಗ್ರೇನ್',
    enLimit: 'Do not take more than 2 tablets a day — take after meals',
    hiLimit: 'दिन में 2 गोली से ज़्यादा न लें — खाने के बाद लें',
    knLimit: 'ದಿನಕ್ಕೆ 2 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ಬೇಡ — ಊಟದ ನಂತರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'meftal': {
    enCondition: 'Period cramps and sudden stomach pain',
    hiCondition: 'पीरियड्स का दर्द और पेट की मरोड़',
    knCondition: 'ಮುಟ್ಟಿನ ನೋವು ಮತ್ತು ಹೊಟ್ಟೆ ಸೆಳೆತ',
    enLimit: 'Take only after food — do not take more than 3 tablets a day',
    hiLimit: 'हमेशा खाने के बाद लें — दिन में 3 गोली से ज़्यादा न लें',
    knLimit: 'ಊಟದ ನಂತರ ಮಾತ್ರ — ದಿನಕ್ಕೆ 3 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ',
  },
  'drotin': {
    enCondition: 'Stomach cramps, kidney pain, and muscle spasms',
    hiCondition: 'पेट की मरोड़, पथरी दर्द और ऐंठन',
    knCondition: 'ಹೊಟ್ಟೆ ನೋವು, ಮೂತ್ರಕೋಶದ ಸೆಳೆತ ಮತ್ತು ಸ್ನಾಯು ನೋವು',
    enLimit: 'Take only the dose your doctor advised (max 3 tablets a day)',
    hiLimit: 'डॉक्टर की बताई खुराक ही लें (दिन में 3 से ज़्यादा नहीं)',
    knLimit: 'ವೈದ್ಯರು ಹೇಳಿದಷ್ಟು ಮಾತ್ರ (ದಿನಕ್ಕೆ 3 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ಬೇಡ)',
  },
  'ecosprin': {
    enCondition: 'Heart protection and blood clot prevention',
    hiCondition: 'दिल की सुरक्षा और खून का थक्का रोकने के लिए',
    knCondition: 'ಹೃದಯದ ರಕ್ಷಣೆ ಮತ್ತು ರಕ್ತ ಹೆಪ್ಪುಗಟ್ಟುವಿಕೆ ತಡೆಗೆ',
    enLimit: 'Take only 1 low-dose tablet once daily after food',
    hiLimit: 'खाने के बाद दिन में केवल 1 गोली लें',
    knLimit: 'ಊಟದ ನಂತರ ದಿನಕ್ಕೆ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'zyrtec': {
    enCondition: 'Sneezing, itching, rashes, and seasonal allergy',
    hiCondition: 'छींक, खुजली, दाने और मौसमी एलर्जी',
    knCondition: 'ಸೀನುವಿಕೆ, ತುರಿಕೆ, ದದ್ದು ಮತ್ತು ಕಾಲೋಚಿತ ಅಲರ್ಜಿ',
    enLimit: 'Take only 1 tablet in 24 hours (may cause sleepiness)',
    hiLimit: '24 घंटे में केवल 1 गोली लें (नींद आ सकती है)',
    knLimit: '24 ಗಂಟೆಗಳಲ್ಲಿ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ (ನಿದ್ದೆ ಬರಬಹುದು)',
  },
  'levocet': {
    enCondition: 'Allergy sneezing, runny nose, and skin itching',
    hiCondition: 'एलर्जी छींक, बहती नाक और त्वचा की खुजली',
    knCondition: 'ಅಲರ್ಜಿ ಸೀನುವಿಕೆ, ಮೂಗು ಸೋರುವಿಕೆ ಮತ್ತು ತುರಿಕೆ',
    enLimit: 'Take only 1 tablet in 24 hours (best at night)',
    hiLimit: '24 घंटे में केवल 1 गोली लें (रात में लेना बेहतर)',
    knLimit: '24 ಗಂಟೆಗಳಲ್ಲಿ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ (ರಾತ್ರಿ ಹೊತ್ತು ಉತ್ತಮ)',
  },
  'allegra 120': {
    enCondition: 'Runny nose, sneezing, and daytime allergy',
    hiCondition: 'बहती नाक, छींक और दिन की एलर्जी',
    knCondition: 'ಮೂಗು ಸೋರುವಿಕೆ, ಸೀನುವಿಕೆ ಮತ್ತು ಹಗಲಿನ ಅಲರ್ಜಿ',
    enLimit: 'Take only 1 tablet once a day',
    hiLimit: 'दिन में केवल 1 गोली एक बार लें',
    knLimit: 'ದಿನಕ್ಕೆ ಒಮ್ಮೆ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'avil 25': {
    enCondition: 'Sudden allergy, itching, hives, and insect bite',
    hiCondition: 'अचानक एलर्जी, खुजली, दाने और कीड़े का काटना',
    knCondition: 'ದಿಢೀರ್ ಅಲರ್ಜಿ, ತುರಿಕೆ, ದದ್ದು ಮತ್ತು ಕೀಟ ಕಡಿತ',
    enLimit: 'Causes strong sleepiness — do not drive after taking',
    hiLimit: 'तेज़ नींद आ सकती है — लेने के बाद गाड़ी न चलाएं',
    knLimit: 'ತೀವ್ರ ನಿದ್ದೆ ಬರಬಹುದು — ತೆಗೆದುಕೊಂಡ ನಂತರ ವಾಹನ ಚಲಾಯಿಸಬೇಡಿ',
  },
  'sinarest': {
    enCondition: 'Common cold, blocked nose, sneezing, and fever',
    hiCondition: 'जुकाम, बंद नाक, छींक और बुखार',
    knCondition: 'ಶೀತ, ಮೂಗು ಕಟ್ಟಿಕೊಳ್ಳುವುದು, ಸೀನುವಿಕೆ ಮತ್ತು ಜ್ವರ',
    enLimit: 'Do not take with other fever tablets — max 3 tablets a day',
    hiLimit: 'अन्य बुखार की गोली के साथ न लें — दिन में 3 से ज़्यादा नहीं',
    knLimit: 'ಬೇರೆ ಜ್ವರದ ಮಾತ್ರೆಯ ಜೊತೆ ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ — ದಿನಕ್ಕೆ 3 ಗಿಂತ ಹೆಚ್ಚು ಬೇಡ',
  },
  'omez 20': {
    enCondition: 'Acidity, heartburn, and stomach burning',
    hiCondition: 'एसिडिटी, सीने में जलन और पेट में जलन',
    knCondition: 'ಅಸಿಡಿಟಿ, ಎದೆ ಉರಿ ಮತ್ತು ಹೊಟ್ಟೆ ಉರಿ',
    enLimit: 'Take only 1 capsule a day before breakfast',
    hiLimit: 'नाश्ते से पहले दिन में केवल 1 कैप्सूल लें',
    knLimit: 'ತಿಂಡಿಗಿಂತ ಮೊದಲು ದಿನಕ್ಕೆ 1 ಕ್ಯಾಪ್ಸೂಲ್ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'pan-d': {
    enCondition: 'Gas, acidity, chest burn, and nausea',
    hiCondition: 'गैस, एसिडिटी, सीने में जलन और उल्टी जैसा लगना',
    knCondition: 'ಗ್ಯಾಸ್, ಅಸಿಡಿಟಿ, ಎದೆ ಉರಿ ಮತ್ತು ವಾಕರಿಕೆ',
    enLimit: 'Take only 1 capsule a day before morning food',
    hiLimit: 'सुबह के खाने से पहले दिन में केवल 1 कैप्सूल लें',
    knLimit: 'ಬೆಳಗಿನ ಊಟದ ಮೊದಲು ದಿನಕ್ಕೆ 1 ಕ್ಯಾಪ್ಸೂಲ್ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'pan 40': {
    enCondition: 'Stomach acid, heartburn, and ulcers',
    hiCondition: 'पेट की गैस, एसिडिटी और अल्सर',
    knCondition: 'ಹೊಟ್ಟೆಯ ಅಸಿಡಿಟಿ, ಎದೆ ಉರಿ ಮತ್ತು ಹುಣ್ಣು',
    enLimit: 'Take only 1 tablet a day before breakfast — swallow whole',
    hiLimit: 'नाश्ते से पहले दिन में केवल 1 गोली लें — साबुत निगलें',
    knLimit: 'ತಿಂಡಿಯ ಮೊದಲು ದಿನಕ್ಕೆ 1 ಮಾತ್ರೆ ಮಾತ್ರ — ಅಗಿಯದೆ ನುಂಗಿ',
  },
  'rabicip': {
    enCondition: 'Sour stomach, reflux, and heartburn',
    hiCondition: 'खट्टी डकार, एसिडिटी और सीने में जलन',
    knCondition: 'ಹುಳಿ ತೇಗು, ಅಸಿಡಿಟಿ ಮತ್ತು ಎದೆ ಉರಿ',
    enLimit: 'Take only 1 tablet a day before morning meal',
    hiLimit: 'सुबह के खाने से पहले दिन में केवल 1 गोली लें',
    knLimit: 'ಬೆಳಗಿನ ಊಟದ ಮೊದಲು ದಿನಕ್ಕೆ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'rantac': {
    enCondition: 'Acidity, gas, and indigestion',
    hiCondition: 'एसिडिटी, गैस और बदहजमी',
    knCondition: 'ಅಸಿಡಿಟಿ, ಗ್ಯಾಸ್ ಮತ್ತು ಅಜೀರ್ಣ',
    enLimit: 'Do not take more than 2 tablets in a day',
    hiLimit: 'एक दिन में 2 गोली से ज़्यादा न लें',
    knLimit: 'ದಿನಕ್ಕೆ 2 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ',
  },
  'digene': {
    enCondition: 'Quick relief from gas, acidity, and bloating',
    hiCondition: 'गैस, एसिडिटी और पेट फूलने से तुरंत राहत',
    knCondition: 'ಗ್ಯಾಸ್, ಅಸಿಡಿಟಿ ಮತ್ತು ಹೊಟ್ಟೆ ಉಬ್ಬರಕ್ಕೆ ತ್ವರಿತ ಪರಿಹಾರ',
    enLimit: 'Take 2 spoons after food — keep 2 hours gap from other tablets',
    hiLimit: 'खाने के बाद 2 चम्मच लें — दूसरी दवा से 2 घंटे का अंतर रखें',
    knLimit: 'ಊಟದ ನಂತರ 2 ಚಮಚ — ಬೇರೆ ಮಾತ್ರೆಗಳ ಜೊತೆ 2 ಗಂಟೆ ಅಂತರವಿರಲಿ',
  },
  'cremaffin plus': {
    enCondition: 'Constipation and hard stools',
    hiCondition: 'कब्ज और पेट साफ न होना',
    knCondition: 'ಮಲಬದ್ಧತೆ ಮತ್ತು ಹೊಟ್ಟೆ ಸ್ವಚ್ಛವಾಗದಿರುವುದು',
    enLimit: 'Take only 1 dose before bedtime — do not use for many days in a row',
    hiLimit: 'रात को सोने से पहले केवल 1 खुराक लें — लगातार कई दिन न लें',
    knLimit: 'ಮಲಗುವ ಮುನ್ನ ಕೇವಲ 1 ಡೋಸ್ ಮಾತ್ರ — ಸತತ ಹೆಚ್ಚು ದಿನ ಬಳಸಬೇಡಿ',
  },
  'duphalac': {
    enCondition: 'Constipation and hard stools',
    hiCondition: 'कब्ज और कड़ा मल',
    knCondition: 'ಮಲಬದ್ಧತೆ ಮತ್ತು ಗಟ್ಟಿ ಮಲ',
    enLimit: 'Do not exceed your measured daily dose — drink plenty of water',
    hiLimit: 'बताई गई मात्रा से ज़्यादा न लें — खूब पानी पिएं',
    knLimit: 'ಹೇಳಿದ ಪ್ರಮಾಣಕ್ಕಿಂತ ಹೆಚ್ಚು ಬೇಡ — ಹೆಚ್ಚು ನೀರು ಕುಡಿಯಿರಿ',
  },
  'ondem': {
    enCondition: 'Nausea and vomiting',
    hiCondition: 'जी मिचलाना और उल्टी',
    knCondition: 'ವಾಕರಿಕೆ ಮತ್ತು ವಾಂತಿ',
    enLimit: 'Do not take more than 2 tablets a day without doctor advice',
    hiLimit: 'डॉक्टर के बिना पूछे दिन में 2 गोली से ज़्यादा न लें',
    knLimit: 'ವೈದ್ಯರ ಸಲಹೆಯಿಲ್ಲದೆ ದಿನಕ್ಕೆ 2 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ಬೇಡ',
  },
  'domstal': {
    enCondition: 'Nausea, vomiting, and heavy stomach',
    hiCondition: 'उल्टी जैसा लगना, जी मिचलाना और भारी पेट',
    knCondition: 'ವಾಕರಿಕೆ, ವಾಂತಿ ಮತ್ತು ಹೊಟ್ಟೆ ಭಾರ',
    enLimit: 'Take only before food — max 3 tablets a day for short use',
    hiLimit: 'खाने से पहले लें — दिन में 3 से ज़्यादा बिल्कुल नहीं',
    knLimit: 'ಊಟದ ಮೊದಲು ಮಾತ್ರ — ದಿನಕ್ಕೆ 3 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ಬೇಡ',
  },
  'eldoper': {
    enCondition: 'Sudden loose motions (diarrhea)',
    hiCondition: 'अचानक दस्त और पेट खराब',
    knCondition: 'ದಿಢೀರ್ ಭೇದಿ ಮತ್ತು ಹೊಟ್ಟೆ ಸಮಸ್ಯೆ',
    enLimit: 'Do not use if you have fever or blood in stool — drink ORS too',
    hiLimit: 'बुखार या खून आने पर न लें — साथ में ORS पिएं',
    knLimit: 'ಜ್ವರ ಅಥವಾ ರಕ್ತದ ಭೇದಿ ಇದ್ದರೆ ಬೇಡ — ಜೊತೆಗೆ ORS ಕುಡಿಯಿರಿ',
  },
  'electral': {
    enCondition: 'Dehydration from loose motions, vomiting, or heat',
    hiCondition: 'दस्त, उल्टी या गर्मी से पानी की कमी',
    knCondition: 'ಭೇದಿ, ವಾಂತಿ ಅಥವಾ ಬಿಸಿಲಿನಿಂದ ನೀರಿನ ಕೊರತೆ',
    enLimit: 'Sip slowly through the day — throw away mixed water after 24 hours',
    hiLimit: 'दिनभर धीरे-धीरे पिएं — 24 घंटे बाद बचा हुआ घोल फेंक दें',
    knLimit: 'ದಿನವಿಡೀ ನಿಧಾನವಾಗಿ ಕುಡಿಯಿರಿ — 24 ಗಂಟೆ ನಂತರ ಉಳಿದ ದ್ರಾವಣ ಬಳಸಬೇಡಿ',
  },
  'mox 500': {
    enCondition: 'Throat, ear, chest, and bacterial infections',
    hiCondition: 'गले, कान, छाती और जीवाणु संक्रमण',
    knCondition: 'ಗಂಟಲು, ಕಿವಿ, ಎದೆ ಮತ್ತು ಬ್ಯಾಕ್ಟೀರಿಯಾ ಸೋಂಕು',
    enLimit: 'Take only the dose your doctor gave — do not skip days',
    hiLimit: 'डॉक्टर द्वारा बताई गई खुराक ही लें — बीच में न छोड़ें',
    knLimit: 'ವೈದ್ಯರು ಹೇಳಿದಷ್ಟು ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ — ಕೋರ್ಸ್ ಮಧ್ಯದಲ್ಲಿ ನಿಲ್ಲಿಸಬೇಡಿ',
  },
  'azithral 500': {
    enCondition: 'Chest infection, throat infection, and skin infection',
    hiCondition: 'छाती का संक्रमण, गले का संक्रमण और त्वचा संक्रमण',
    knCondition: 'ಎದೆ ಸೋಂಕು, ಗಂಟಲು ಸೋಂಕು ಮತ್ತು ಚರ್ಮದ ಸೋಂಕು',
    enLimit: 'Take only 1 tablet a day for the prescribed days',
    hiLimit: 'डॉक्टर द्वारा बताए दिनों तक दिन में केवल 1 गोली लें',
    knLimit: 'ವೈದ್ಯರು ಹೇಳಿದ ದಿನಗಳವರೆಗೆ ದಿನಕ್ಕೆ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'augmentin 625': {
    enCondition: 'Sinus, tooth, ear, and strong bacterial infections',
    hiCondition: 'साइनस, दांत, कान और गंभीर जीवाणु संक्रमण',
    knCondition: 'ಸೈನಸ್, ಹಲ್ಲು, ಕಿವಿ ಮತ್ತು ತೀವ್ರ ಬ್ಯಾಕ್ಟೀರಿಯಾ ಸೋಂಕು',
    enLimit: 'Do not take more than 2 tablets a day — take with food',
    hiLimit: 'दिन में 2 गोली से ज़्यादा न लें — खाने के साथ लें',
    knLimit: 'ದಿನಕ್ಕೆ 2 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ಬೇಡ — ಊಟದ ಜೊತೆ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'taxim-o': {
    enCondition: 'Typhoid, urine, throat, and ear infection',
    hiCondition: 'टाइफाइड, पेशाब, गले और कान का संक्रमण',
    knCondition: 'ಟೈಫಾಯಿಡ್, ಮೂತ್ರ, ಗಂಟಲು ಮತ್ತು ಕಿವಿ ಸೋಂಕು',
    enLimit: 'Take only as prescribed — finish the full course',
    hiLimit: 'डॉक्टर के बताए अनुसार ही लें — पूरा कोर्स खत्म करें',
    knLimit: 'ವೈದ್ಯರ ಸಲಹೆಯಂತೆಯೇ ತೆಗೆದುಕೊಳ್ಳಿ — ಪೂರ್ಣ ಕೋರ್ಸ್ ಮುಗಿಸಿ',
  },
  'ciplox': {
    enCondition: 'Urine and stomach bacterial infection',
    hiCondition: 'पेशाब और पेट का जीवाणु संक्रमण',
    knCondition: 'ಮೂತ್ರ ಮತ್ತು ಹೊಟ್ಟೆಯ ಬ್ಯಾಕ್ಟೀರಿಯಾ ಸೋಂಕು',
    enLimit: 'Do not take with milk or calcium — follow doctor dose only',
    hiLimit: 'दूध या कैल्शियम के साथ न लें — डॉक्टर की खुराक ही लें',
    knLimit: 'ಹಾಲು ಅಥವಾ ಕ್ಯಾಲ್ಸಿಯಂ ಜೊತೆ ಬೇಡ — ವೈದ್ಯರು ಹೇಳಿದಷ್ಟು ಮಾತ್ರ',
  },
  'doxy-1': {
    enCondition: 'Skin, acne, and chest bacterial infection',
    hiCondition: 'त्वचा, मुंहासे और छाती का संक्रमण',
    knCondition: 'ಚರ್ಮ, ಮೊಡವೆ ಮತ್ತು ಎದೆಯ ಬ್ಯಾಕ್ಟೀರಿಯಾ ಸೋಂಕು',
    enLimit: 'Take with a full glass of water — do not lie down for 30 min',
    hiLimit: 'पूरे गिलास पानी के साथ लें — 30 मिनट तक लेटें नहीं',
    knLimit: 'ಪೂರ್ಣ ಲೋಟ ನೀರಿನೊಂದಿಗೆ ತೆಗೆದುಕೊಳ್ಳಿ — 30 ನಿಮಿಷ ಮಲಗಬೇಡಿ',
  },
  'flagyl': {
    enCondition: 'Stomach, gut, and dental infection',
    hiCondition: 'पेट, आंत और दांत का संक्रमण',
    knCondition: 'ಹೊಟ್ಟೆ, ಕರುಳು ಮತ್ತು ಹಲ್ಲಿನ ಸೋಂಕು',
    enLimit: 'STRICTLY avoid alcohol while taking this medicine',
    hiLimit: 'यह दवा लेते समय शराब बिल्कुल न पिएं',
    knLimit: 'ಈ ಮಾತ್ರೆ ತೆಗೆದುಕೊಳ್ಳುವಾಗ ಮದ್ಯಪಾನ ಸಂಪೂರ್ಣ ನಿಷಿದ್ಧ',
  },
  'zenflox': {
    enCondition: 'Urine, gut, and throat infection',
    hiCondition: 'पेशाब, पेट और गले का संक्रमण',
    knCondition: 'ಮೂತ್ರ, ಹೊಟ್ಟೆ ಮತ್ತು ಗಂಟಲು ಸೋಂಕು',
    enLimit: 'Only take the doctor-prescribed dose and drink extra water',
    hiLimit: 'केवल डॉक्टर की बताई खुराक लें और खूब पानी पिएं',
    knLimit: 'ವೈದ್ಯರು ಹೇಳಿದಷ್ಟು ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ ಮತ್ತು ಹೆಚ್ಚು ನೀರು ಕುಡಿಯಿರಿ',
  },
  'glycomet 500': {
    enCondition: 'High blood sugar (Type 2 diabetes)',
    hiCondition: 'बढ़ा हुआ शुगर (टाइप 2 डायबिटीज़)',
    knCondition: 'ಹೆಚ್ಚಿದ ರಕ್ತದ ಸಕ್ಕರೆ (ಟೈಪ್ 2 ಮಧುಮೇಹ)',
    enLimit: 'Do not take extra tablets — always follow your doctor’s sugar plan',
    hiLimit: 'अतिरिक्त गोली न लें — हमेशा डॉक्टर की शुगर योजना मानें',
    knLimit: 'ಹೆಚ್ಚುವರಿ ಮಾತ್ರೆ ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ — ವೈದ್ಯರ ಸಲಹೆಯಂತೆಯೇ ಬಳಸಿ',
  },
  'amaryl': {
    enCondition: 'High blood sugar (Type 2 diabetes)',
    hiCondition: 'बढ़ा हुआ शुगर (टाइप 2 डायबिटीज़)',
    knCondition: 'ಹೆಚ್ಚಿದ ರಕ್ತದ ಸಕ್ಕರೆ (ಟೈಪ್ 2 ಮಧುಮೇಹ)',
    enLimit: 'Never skip food after taking — can drop sugar too low',
    hiLimit: 'लेने के बाद खाना न छोड़ें — शुगर बहुत कम हो सकता है',
    knLimit: 'ತೆಗೆದುಕೊಂಡ ನಂತರ ಊಟ ಬಿಡಬೇಡಿ — ಶುಗರ್ ತುಂಬಾ ಕಡಿಮೆಯಾಗಬಹುದು',
  },
  'januvia': {
    enCondition: 'Daily sugar control for Type 2 diabetes',
    hiCondition: 'टाइप 2 डायबिटीज़ में रोज़ाना शुगर नियंत्रण',
    knCondition: 'ಟೈಪ್ 2 ಮಧುಮೇಹದಲ್ಲಿ ದೈನಂದಿನ ಶುಗರ್ ನಿಯಂತ್ರಣ',
    enLimit: 'Take only 1 tablet once a day',
    hiLimit: 'दिन में केवल 1 गोली एक बार लें',
    knLimit: 'ದಿನಕ್ಕೆ ಒಮ್ಮೆ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'telma 40': {
    enCondition: 'High blood pressure and heart protection',
    hiCondition: 'हाई ब्लड प्रेशर और दिल की सुरक्षा',
    knCondition: 'ಅಧಿಕ ರಕ್ತದೊತ್ತಡ (ಬಿಪಿ) ಮತ್ತು ಹೃದಯದ ರಕ್ಷಣೆ',
    enLimit: 'Take only 1 tablet once a day at the same time',
    hiLimit: 'रोज़ एक ही समय पर केवल 1 गोली लें',
    knLimit: 'ಪ್ರತಿದಿನ ಒಂದೇ ಸಮಯಕ್ಕೆ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'stamlo': {
    enCondition: 'High blood pressure and heart health',
    hiCondition: 'हाई ब्लड प्रेशर और दिल की सेहत',
    knCondition: 'ಅಧಿಕ ರಕ್ತದೊತ್ತಡ (ಬಿಪಿ) ಮತ್ತು ಹೃದಯದ ಆರೋಗ್ಯ',
    enLimit: 'Take only 1 tablet once daily — never double a missed dose',
    hiLimit: 'दिन में केवल 1 गोली लें — छूटी खुराक दोगुनी न करें',
    knLimit: 'ದಿನಕ್ಕೆ 1 ಮಾತ್ರೆ ಮಾತ್ರ — ತಪ್ಪಿದ ಡೋಸ್ ಎರಡು ಪಟ್ಟು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ',
  },
  'losar': {
    enCondition: 'High blood pressure and kidney protection',
    hiCondition: 'हाई ब्लड प्रेशर और किडनी की सुरक्षा',
    knCondition: 'ಅಧಿಕ ರಕ್ತದೊತ್ತಡ (ಬಿಪಿ) ಮತ್ತು ಮೂತ್ರಪಿಂಡ ರಕ್ಷಣೆ',
    enLimit: 'Take only 1 tablet once daily at the same time',
    hiLimit: 'रोज़ एक ही समय पर केवल 1 गोली लें',
    knLimit: 'ಪ್ರತಿದಿನ ಒಂದೇ ಸಮಯಕ್ಕೆ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'aten 50': {
    enCondition: 'High blood pressure and fast heartbeat',
    hiCondition: 'हाई ब्लड प्रेशर और तेज़ धड़कन',
    knCondition: 'ಅಧಿಕ ಬಿಪಿ ಮತ್ತು ವೇಗವಾದ ಹೃದಯ ಬಡಿತ',
    enLimit: 'Do not stop suddenly — take only 1 prescribed dose a day',
    hiLimit: 'अचानक बंद न करें — दिन में केवल 1 बताई खुराक लें',
    knLimit: 'ದಿಢೀರ್ ನಿಲ್ಲಿಸಬೇಡಿ — ದಿನಕ್ಕೆ ವೈದ್ಯರು ಹೇಳಿದ 1 ಮಾತ್ರೆ ಮಾತ್ರ',
  },
  'metolar': {
    enCondition: 'High blood pressure and palpitations',
    hiCondition: 'हाई ब्लड प्रेशर और घबराहट',
    knCondition: 'ಅಧಿಕ ಬಿಪಿ ಮತ್ತು ಹೃದಯ ಬಡಿತದ ಏರುಪೇರು',
    enLimit: 'Swallow whole — do not crush or skip days suddenly',
    hiLimit: 'साबुत निगलें — तोड़ें नहीं और अचानक बंद न करें',
    knLimit: 'ಅಗಿಯದೆ ಪೂರ್ತಿ ನುಂಗಿ — ದಿಢೀರ್ ನಿಲ್ಲಿಸಬೇಡಿ',
  },
  'atorva 10': {
    enCondition: 'High cholesterol and heart health',
    hiCondition: 'हाई कोलेस्ट्रॉल और दिल की सेहत',
    knCondition: 'ಹೆಚ್ಚಿದ ಕೊಲೆಸ್ಟ್ರಾಲ್ ಮತ್ತು ಹೃದಯದ ಆರೋಗ್ಯ',
    enLimit: 'Take only 1 tablet once daily at night',
    hiLimit: 'रात में केवल 1 गोली दिन में एक बार लें',
    knLimit: 'ರಾತ್ರಿ ಹೊತ್ತು ದಿನಕ್ಕೆ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'rosuvas': {
    enCondition: 'High cholesterol and heart protection',
    hiCondition: 'हाई कोलेस्ट्रॉल और दिल की सुरक्षा',
    knCondition: 'ಹೆಚ್ಚಿದ ಕೊಲೆಸ್ಟ್ರಾಲ್ ಮತ್ತು ಹೃದಯದ ರಕ್ಷಣೆ',
    enLimit: 'Take only 1 tablet once daily',
    hiLimit: 'दिन में केवल 1 गोली एक बार लें',
    knLimit: 'ದಿನಕ್ಕೆ ಒಮ್ಮೆ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'clopitab': {
    enCondition: 'Prevents harmful blood clots in the heart',
    hiCondition: 'दिल और नसों में खून का थक्का बनने से रोकता है',
    knCondition: 'ಹೃದಯ ಮತ್ತು ರಕ್ತನಾಳಗಳಲ್ಲಿ ಹೆಪ್ಪುಗಟ್ಟುವಿಕೆ ತಡೆಗೆ',
    enLimit: 'Take only 1 tablet daily — tell doctor if unusual bruising occurs',
    hiLimit: 'दिन में केवल 1 गोली लें — असामान्य नील पड़ने पर तुरंत बताएं',
    knLimit: 'ದಿನಕ್ಕೆ 1 ಮಾತ್ರೆ ಮಾತ್ರ — ಅಸಹಜ ರಕ್ತಸ್ರಾವ ಇದ್ದರೆ ವೈದ್ಯರಿಗೆ ತಿಳಿಸಿ',
  },
  'sumatriptan': {
    enCondition: 'Severe migraine headache',
    hiCondition: 'तेज़ माइग्रेन सिरदर्द',
    knCondition: 'ತೀವ್ರ ಮೈಗ್ರೇನ್ ತಲೆನೋವು',
    enLimit: 'Do not take more than 2 tablets in 24 hours',
    hiLimit: '24 घंटे में 2 गोली से ज़्यादा न लें',
    knLimit: '24 ಗಂಟೆಗಳಲ್ಲಿ 2 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ',
  },
  'vertin': {
    enCondition: 'Dizziness, spinning feeling (vertigo)',
    hiCondition: 'चक्कर आना और सिर घूमना',
    knCondition: 'ತಲೆತಿರುಗುವಿಕೆ ಮತ್ತು ಸುತ್ತುವ ಅನುಭವ (ವರ್ಟಿಗೋ)',
    enLimit: 'Take only after food — follow your doctor’s daily count',
    hiLimit: 'हमेशा खाने के बाद लें — डॉक्टर की बताई संख्या मानें',
    knLimit: 'ಊಟದ ನಂತರ ಮಾತ್ರ — ವೈದ್ಯರು ಹೇಳಿದಷ್ಟು ಮಾತ್ರೆ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'thyronorm 50': {
    enCondition: 'Low thyroid hormone (thyroid balance)',
    hiCondition: 'कम थायरॉयड हार्मोन (थायरॉयड संतुलन)',
    knCondition: 'ಕಡಿಮೆ ಥೈರಾಯ್ಡ್ ಹಾರ್ಮೋನ್ (ಥೈರಾಯ್ಡ್ ಸಮತೋಲನ)',
    enLimit: 'Take only 1 tablet on an empty stomach every morning',
    hiLimit: 'हर सुबह खाली पेट केवल 1 गोली लें',
    knLimit: 'ಪ್ರತಿದಿನ ಬೆಳಿಗ್ಗೆ ಖಾಲಿ ಹೊಟ್ಟೆಯಲ್ಲಿ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'benadryl': {
    enCondition: 'Dry cough, throat irritation, and cold',
    hiCondition: 'सूखी खांसी, गले में खराश और जुकाम',
    knCondition: 'ಒಣ ಕೆಮ್ಮು, ಗಂಟಲು ಕೆರೆತ ಮತ್ತು ಶೀತ',
    enLimit: 'Do not take more than 3 small spoonfuls (30 ml) in a day',
    hiLimit: 'एक दिन में 3 चम्मच (30 ml) से ज़्यादा न लें',
    knLimit: 'ದಿನಕ್ಕೆ 3 ಚಮಚಕ್ಕಿಂತ (30 ಮಿಲಿ) ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ',
  },
  'ascoril ls': {
    enCondition: 'Wet cough with thick mucus / phlegm',
    hiCondition: 'बलगम वाली गीली खांसी',
    knCondition: 'ಕಫ ಇರುವ ಕೆಮ್ಮು ಮತ್ತು ಉಸಿರಾಟದ ತೊಂದರೆ',
    enLimit: 'Do not take more than 3 measured doses a day',
    hiLimit: 'एक दिन में 3 खुराक से ज़्यादा न लें',
    knLimit: 'ದಿನಕ್ಕೆ 3 ಅಳತೆಯ ಡೋಸ್‌ಗಿಂತ ಹೆಚ್ಚು ಬೇಡ',
  },
  'grilinctus': {
    enCondition: 'Wet cough with chest mucus',
    hiCondition: 'छाती में जमा बलगम वाली खांसी',
    knCondition: 'ಎದೆಯಲ್ಲಿ ಕಫ ಇರುವ ಕೆಮ್ಮು',
    enLimit: 'Use measuring cup — do not take more than 3 doses a day',
    hiLimit: 'मापने वाले कप का उपयोग करें — दिन में 3 खुराक से ज़्यादा नहीं',
    knLimit: 'ಅಳತೆ ಕಪ್ ಬಳಸಿ — ದಿನಕ್ಕೆ 3 ಡೋಸ್‌ಗಿಂತ ಹೆಚ್ಚು ಬೇಡ',
  },
  'asthal': {
    enCondition: 'Sudden asthma attack and tight breathing',
    hiCondition: 'अचानक अस्थमा और सांस फूलना',
    knCondition: 'ದಿಢೀರ್ ಅಸ್ತಮಾ ಮತ್ತು ಉಸಿರಾಟದ ಬಿಗಿತ',
    enLimit: 'Do not exceed the puffs written by your doctor — see a doctor if breathing stays tight',
    hiLimit: 'डॉक्टर के बताए पफ से ज़्यादा न लें — आराम न हो तो तुरंत दिखाएं',
    knLimit: 'ವೈದ್ಯರು ಹೇಳಿದ ಪಫ್‌ಗಿಂತ ಹೆಚ್ಚು ಬಳಸಬೇಡಿ — ಉಸಿರು ತೊಂದರೆ ಮುಂದುವರಿದರೆ ವೈದ್ಯರನ್ನು ಭೇಟಿ ಮಾಡಿ',
  },
  'budecort': {
    enCondition: 'Daily asthma control and lung swelling',
    hiCondition: 'रोज़ाना अस्थमा नियंत्रण और फेफड़ों की सूजन',
    knCondition: 'ದೈನಂದಿನ ಅಸ್ತಮಾ ನಿಯಂತ್ರಣ ಮತ್ತು ಶ್ವಾಸಕೋಶದ ಊತ',
    enLimit: 'Use only twice a day as prescribed and rinse your mouth after',
    hiLimit: 'दिन में केवल 2 बार बताए अनुसार लें और बाद में कुल्ला करें',
    knLimit: 'ದಿನಕ್ಕೆ 2 ಬಾರಿ ಮಾತ್ರ ಬಳಸಿ ಮತ್ತು ನಂತರ ಬಾಯಿ ತೊಳೆಯಿರಿ',
  },
  'foracort': {
    enCondition: 'Daily asthma and breathing control',
    hiCondition: 'रोज़ाना अस्थमा और सांस का नियंत्रण',
    knCondition: 'ದೈನಂದಿನ ಅಸ್ತಮಾ ಮತ್ತು ಉಸಿರಾಟ ನಿಯಂತ್ರಣ',
    enLimit: 'Use twice a day only — always rinse mouth with water after',
    hiLimit: 'दिन में केवल 2 बार लें — बाद में पानी से कुल्ला ज़रूर करें',
    knLimit: 'ದಿನಕ್ಕೆ 2 ಬಾರಿ ಮಾತ್ರ — ಬಳಸಿದ ನಂತರ ಬಾಯಿ ತೊಳೆಯಿರಿ',
  },
  'refresh tears': {
    enCondition: 'Dry, tired, burning, or itchy eyes',
    hiCondition: 'सूखी, थकी या जलन वाली आंखें',
    knCondition: 'ಒಣಗಿದ, ಸುಸ್ತಾದ ಅಥವಾ ಉರಿಯುವ ಕಣ್ಣುಗಳು',
    enLimit: 'Put 1 to 2 drops only when needed (usually up to 4 times a day)',
    hiLimit: 'ज़रूरत पड़ने पर 1 से 2 बूंद डालें (दिन में 4 बार तक)',
    knLimit: 'ಅಗತ್ಯವಿರುವಾಗ 1 ರಿಂದ 2 ಹನಿ ಹಾಕಿ (ದಿನಕ್ಕೆ 4 ಬಾರಿ ವರೆಗೆ)',
  },
  'moxicip': {
    enCondition: 'Eye infection and red sticky eyes (pink eye)',
    hiCondition: 'आंखों का संक्रमण और लाल आंखें',
    knCondition: 'ಕಣ್ಣಿನ ಸೋಂಕು ಮತ್ತು ಕೆಂಪಾದ ಕಣ್ಣುಗಳು',
    enLimit: 'Use only the drops prescribed — throw away 30 days after opening',
    hiLimit: 'डॉक्टर के बताए अनुसार ही डालें — खुलने के 30 दिन बाद फेंक दें',
    knLimit: 'ವೈದ್ಯರು ಹೇಳಿದಂತೆ ಮಾತ್ರ ಹಾಕಿ — ತೆರೆದ 30 ದಿನಗಳ ನಂತರ ಬಳಸಬೇಡಿ',
  },
  'otrivin oxy': {
    enCondition: 'Blocked nose and sinus pressure',
    hiCondition: 'बंद नाक और साइनस का भारीपन',
    knCondition: 'ಮೂಗು ಕಟ್ಟಿಕೊಳ್ಳುವುದು ಮತ್ತು ಸೈನಸ್ ಒತ್ತಡ',
    enLimit: 'Do not use more than 3 times a day or for more than 7 days',
    hiLimit: 'दिन में 3 बार से ज़्यादा या 7 दिन से अधिक न लें',
    knLimit: 'ದಿನಕ್ಕೆ 3 ಬಾರಿಗಿಂತ ಹೆಚ್ಚು ಅಥವಾ 7 ದಿನಕ್ಕಿಂತ ಹೆಚ್ಚು ಬಳಸಬೇಡಿ',
  },
  'montair lc': {
    enCondition: 'Allergy sneezing, blocked nose, and mild asthma',
    hiCondition: 'एलर्जी की छींक, बंद नाक और हल्का अस्थमा',
    knCondition: 'ಅಲರ್ಜಿ ಸೀನುವಿಕೆ, ಮೂಗು ಕಟ್ಟುವುದು ಮತ್ತು ಸಣ್ಣ ಅಸ್ತಮಾ',
    enLimit: 'Take only 1 tablet once every evening',
    hiLimit: 'हर शाम केवल 1 गोली दिन में एक बार लें',
    knLimit: 'ಪ್ರತಿದಿನ ಸಂಜೆ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ',
  },
  'd-rise 60k': {
    enCondition: 'Low Vitamin D and weak bones',
    hiCondition: 'विटामिन D की कमी और कमजोर हड्डियां',
    knCondition: 'ವಿಟಮಿನ್ D ಕೊರತೆ ಮತ್ತು ದುರ್ಬಲ ಮೂಳೆಗಳು',
    enLimit: 'Take only 1 capsule ONCE A WEEK — never take it daily',
    hiLimit: 'हफ़्ते में केवल 1 कैप्सूल लें — रोज़ बिल्कुल न लें',
    knLimit: 'ವಾರಕ್ಕೆ ಕೇವಲ 1 ಕ್ಯಾಪ್ಸೂಲ್ ಮಾತ್ರ — ಪ್ರತಿದಿನ ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ',
  },
  'shelcal': {
    enCondition: 'Weak bones, calcium gap, and joint care',
    hiCondition: 'कमजोर हड्डियां और कैल्शियम की कमी',
    knCondition: 'ದುರ್ಬಲ ಮೂಳೆಗಳು ಮತ್ತು ಕ್ಯಾಲ್ಸಿಯಂ ಕೊರತೆ',
    enLimit: 'Take only 1 to 2 tablets daily after food',
    hiLimit: 'खाने के बाद दिन में केवल 1 से 2 गोली लें',
    knLimit: 'ಊಟದ ನಂತರ ದಿನಕ್ಕೆ 1 ರಿಂದ 2 ಮಾತ್ರೆ ಮಾತ್ರ',
  },
  'becosules': {
    enCondition: 'Mouth ulcers, tiredness, and vitamin gap',
    hiCondition: 'मुंह के छाले, थकान और विटामिन की कमी',
    knCondition: 'ಬಾಯಿ ಹುಣ್ಣು, ಆಯಾಸ ಮತ್ತು ವಿಟಮಿನ್ ಕೊರತೆ',
    enLimit: 'Take only 1 capsule once daily after breakfast',
    hiLimit: 'नाश्ते के बाद दिन में केवल 1 कैप्सूल लें',
    knLimit: 'ತಿಂಡಿಯ ನಂತರ ದಿನಕ್ಕೆ 1 ಕ್ಯಾಪ್ಸೂಲ್ ಮಾತ್ರ',
  },
  'neurobion': {
    enCondition: 'Tingling, numbness, and weak nerves',
    hiCondition: 'झुनझुनी, सुन्नपन और नसों की कमजोरी',
    knCondition: 'ಜುಮ್ ಎನ್ನುವುದು, ಮರಗಟ್ಟುವಿಕೆ ಮತ್ತು ನರ ದೌರ್ಬಲ್ಯ',
    enLimit: 'Take only 1 tablet once daily after food',
    hiLimit: 'खाने के बाद दिन में केवल 1 गोली लें',
    knLimit: 'ಊಟದ ನಂತರ ದಿನಕ್ಕೆ 1 ಮಾತ್ರೆ ಮಾತ್ರ',
  },
  'limcee': {
    enCondition: 'Low immunity, cold recovery, and Vitamin C',
    hiCondition: 'कम इम्युनिटी, सर्दी से राहत और विटामिन C',
    knCondition: 'ಕಡಿಮೆ ರೋಗನಿರೋಧಕ ಶಕ್ತಿ, ಶೀತ ಮತ್ತು ವಿಟಮಿನ್ C',
    enLimit: 'Do not chew more than 1 to 2 tablets a day',
    hiLimit: 'दिन में 1 से 2 गोली से ज़्यादा न लें',
    knLimit: 'ದಿನಕ್ಕೆ 1 ರಿಂದ 2 ಮಾತ್ರೆಗಿಂತ ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ',
  },
  'zincovit': {
    enCondition: 'General weakness, tiredness, and low immunity',
    hiCondition: 'कमजोरी, थकान और कम रोग प्रतिरोधक क्षमता',
    knCondition: 'ಸಾಮಾನ್ಯ ದೌರ್ಬಲ್ಯ, ಆಯಾಸ ಮತ್ತು ಕಡಿಮೆ ಇಮ್ಯೂನಿಟಿ',
    enLimit: 'Take only 1 tablet once a day after a meal',
    hiLimit: 'खाने के बाद दिन में केवल 1 गोली लें',
    knLimit: 'ಊಟದ ನಂತರ ದಿನಕ್ಕೆ 1 ಮಾತ್ರೆ ಮಾತ್ರ',
  },
  'autrin': {
    enCondition: 'Low blood iron (anemia) and tiredness',
    hiCondition: 'खून की कमी (एनीमिया) और थकान',
    knCondition: 'ರಕ್ತಹೀನತೆ (ಕಬ್ಬಿಣದ ಕೊರತೆ) ಮತ್ತು ಆಯಾಸ',
    enLimit: 'Take only 1 capsule daily — do not take with milk or tea',
    hiLimit: 'दिन में केवल 1 कैप्सूल लें — दूध या चाय के साथ न लें',
    knLimit: 'ದಿನಕ್ಕೆ 1 ಕ್ಯಾಪ್ಸೂಲ್ ಮಾತ್ರ — ಹಾಲು ಅಥವಾ ಟೀ ಜೊತೆ ಬೇಡ',
  },
  'folvite': {
    enCondition: 'Low folic acid and anemia support',
    hiCondition: 'फोलिक एसिड की कमी और खून बनाने में सहायक',
    knCondition: 'ಫೋಲಿಕ್ ಆಸಿಡ್ ಕೊರತೆ ಮತ್ತು ರಕ್ತಹೀನತೆಗೆ ಸಹಕಾರಿ',
    enLimit: 'Take only 1 tablet once daily',
    hiLimit: 'दिन में केवल 1 गोली एक बार लें',
    knLimit: 'ದಿನಕ್ಕೆ ಒಮ್ಮೆ ಕೇವಲ 1 ಮಾತ್ರೆ ಮಾತ್ರ',
  },
  'betadine': {
    enCondition: 'Cleans minor cuts, scrapes, and small wounds',
    hiCondition: 'छोटे कट, खरोंच और घाव साफ करने के लिए',
    knCondition: 'ಸಣ್ಣ ಗಾಯ, ತರಚಿದ ಗಾಯ ಸ್ವಚ್ಛಗೊಳಿಸಲು',
    enLimit: 'FOR SKIN ONLY — NEVER drink or put in eyes',
    hiLimit: 'केवल त्वचा पर लगाने के लिए — कभी न पिएं, आंख में न डालें',
    knLimit: 'ಚರ್ಮಕ್ಕೆ ಮಾತ್ರ — ಎಂದಿಗೂ ಕುಡಿಯಬೇಡಿ, ಕಣ್ಣಿಗೆ ಹಾಕಬೇಡಿ',
  },
  'clotrimazole': {
    enCondition: 'Fungal skin itching and ringworm',
    hiCondition: 'फंगल खुजली और दाद',
    knCondition: 'ಫಂಗಲ್ ಚರ್ಮದ ತುರಿಕೆ ಮತ್ತು ಹುಳುಕಡ್ಡಿ',
    enLimit: 'Apply lightly on clean skin — do not swallow',
    hiLimit: 'साफ त्वचा पर हल्का लगाएं — निगलें नहीं',
    knLimit: 'ಶುದ್ಧ ಚರ್ಮದ ಮೇಲೆ ಹಚ್ಚಿ — ನುಂಗಬೇಡಿ',
  },
};

function findEntry(medicine: Pick<Medicine, 'name' | 'genericName'>): LocalizedMedInfo | null {
  const hay = `${medicine.name} ${medicine.genericName}`.toLowerCase();
  for (const [key, val] of Object.entries(MED_INFO_MAP)) {
    if (hay.includes(key)) return val;
  }
  return null;
}

export function getMedicineConditions(
  medicine: Pick<Medicine, 'name' | 'genericName' | 'usedFor' | 'symptoms'>,
  language: AppLanguage,
): { kannada: string; secondary: string | null } {
  const entry = findEntry(medicine);
  if (entry) {
    const kn = entry.knCondition;
    if (language === 'kn') {
      return { kannada: kn, secondary: entry.enCondition };
    }
    if (language === 'hi') {
      return { kannada: kn, secondary: entry.hiCondition };
    }
    return { kannada: kn, secondary: entry.enCondition };
  }

  const fallbackEn = medicine.usedFor || medicine.symptoms.join(', ') || 'General care';
  return {
    kannada: 'ಸಾಮಾನ್ಯ ಆರೋಗ್ಯ ಆರೈಕೆಗಾಗಿ',
    secondary: fallbackEn,
  };
}

export function getPlainDosageLimit(
  medicine: Pick<Medicine, 'name' | 'genericName' | 'dosageForm' | 'maxDailyDosage' | 'maxDailyDoses'>,
  language: AppLanguage,
): string {
  const entry = findEntry(medicine);
  if (entry) {
    if (language === 'kn') return entry.knLimit;
    if (language === 'hi') return entry.hiLimit;
    return entry.enLimit;
  }
  if (medicine.maxDailyDoses && medicine.maxDailyDoses > 0) {
    const u = medicine.maxDailyDoses;
    if (language === 'kn') return `ದಿನಕ್ಕೆ ${u} ${medicine.dosageForm.toLowerCase()} ಗಿಂತ ಹೆಚ್ಚು ತೆಗೆದುಕೊಳ್ಳಬೇಡಿ`;
    if (language === 'hi') return `एक दिन में ${u} से ज़्यादा खुराक न लें`;
    return `Do not take more than ${u} ${u === 1 ? 'dose' : 'doses'} in one day`;
  }
  if (language === 'kn') return 'ವೈದ್ಯರು ಹೇಳಿದಷ್ಟು ಮಾತ್ರ ತೆಗೆದುಕೊಳ್ಳಿ';
  if (language === 'hi') return 'केवल डॉक्टर द्वारा बताई गई मात्रा में लें';
  return medicine.maxDailyDosage || 'Follow only the amount advised by your doctor';
}
