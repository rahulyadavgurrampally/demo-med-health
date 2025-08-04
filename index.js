import fetch from "node-fetch";

const API_KEY = "ak_7c2b9ba78f38f6ea1745b9b8319f13d7768f5655172e38a2";
const BASE_URL = "https://assessment.ksensetech.com/api";

/* -------------------------
   Risk Scoring Functions
------------------------- */
function getBloodPressureRisk(bp) {
  if (!bp || typeof bp !== "string" || !bp.includes("/")) return { score: 0, invalid: true };
  
  const [sysRaw, diaRaw] = bp.split("/");
  const sys = parseInt(sysRaw, 10);
  const dia = parseInt(diaRaw, 10);

  if (isNaN(sys) || isNaN(dia)) return { score: 0, invalid: true };

  // BP scoring
  if (sys < 120 && dia < 80) return { score: 1, invalid: false };
  if (sys >= 120 && sys <= 129 && dia < 80) return { score: 2, invalid: false };
  if ((sys >= 130 && sys <= 139) || (dia >= 80 && dia <= 89)) return { score: 3, invalid: false };
  if (sys >= 140 || dia >= 90) return { score: 4, invalid: false };

  return { score: 0, invalid: true };
}

function getTemperatureRisk(temp) {
  // Convert numeric strings to number
  if (typeof temp === "string") {
    const numTemp = parseFloat(temp);
    if (!isNaN(numTemp)) temp = numTemp;
  }

  if (typeof temp !== "number" || isNaN(temp)) return { score: 0, invalid: true };
  if (temp <= 99.5) return { score: 0, invalid: false };
  if (temp >= 99.6 && temp <= 100.9) return { score: 1, invalid: false };
  if (temp >= 101) return { score: 2, invalid: false };
  return { score: 0, invalid: true };
}

function getAgeRisk(age) {
  if (typeof age === "string") {
    const numAge = parseInt(age, 10);
    if (!isNaN(numAge)) age = numAge;
  }

  if (typeof age !== "number" || isNaN(age)) return { score: 0, invalid: true };
  if (age < 40) return { score: 1, invalid: false };
  if (age >= 40 && age <= 65) return { score: 1, invalid: false };
  if (age > 65) return { score: 2, invalid: false };
  return { score: 0, invalid: true };
}

/* -------------------------
   Fetch Patients (Handles Errors & Rate Limit)
------------------------- */
async function fetchPatients() {
  let allPatients = [];
  let page = 1;
  let hasNext = true;

  while (hasNext) {
    try {
      const res = await fetch(`${BASE_URL}/patients?page=${page}&limit=5`, {
        headers: { "x-api-key": API_KEY }
      });

      if (res.status === 429) { 
        console.log(`Rate limit on page ${page}, waiting 1.5s...`);
        await new Promise(r => setTimeout(r, 1500));
        continue;
      }

      if (!res.ok) {
        console.log(`Error ${res.status} on page ${page}, retrying in 1.5s...`);
        await new Promise(r => setTimeout(r, 1500));
        continue;
      }

      const data = await res.json();

      if (!data.data || !Array.isArray(data.data)) {
        console.log(`Invalid data on page ${page}, retrying...`);
        await new Promise(r => setTimeout(r, 1500));
        continue;
      }

      allPatients.push(...data.data);
      hasNext = data.pagination?.hasNext;
      page++;

      // Delay between requests to avoid rate limit
      await new Promise(r => setTimeout(r, 1000));

    } catch (err) {
      console.log(`Error fetching page ${page}: ${err.message}, retrying...`);
      await new Promise(r => setTimeout(r, 1500));
    }
  }

  console.log(`Successfully fetched ${allPatients.length} patients`);
  return allPatients;
}

/* -------------------------
   Categorize Patients
------------------------- */
function categorizePatients(patients) {
  const highRisk = [];
  const fever = [];
  const dataIssues = [];

  for (const p of patients) {
    const bp = getBloodPressureRisk(p.blood_pressure);
    const temp = getTemperatureRisk(p.temperature);
    const age = getAgeRisk(p.age);

    const hasInvalid = bp.invalid || temp.invalid || age.invalid;

    // Refined High-Risk Criteria
    if (
      bp.score === 4 ||                            // Stage 2 BP
      temp.score === 2 ||                          // High fever
      (bp.score === 3 && temp.score >= 1)          // Stage 1 BP + any fever
    ) {
      highRisk.push(p.patient_id);
    }

    // Fever patients
    if (!temp.invalid && typeof p.temperature === "number" && p.temperature >= 99.6) fever.push(p.patient_id);
    if (!temp.invalid && typeof p.temperature === "string" && parseFloat(p.temperature) >= 99.6) fever.push(p.patient_id);

    // Data quality issues
    if (hasInvalid) dataIssues.push(p.patient_id);
  }

  return { highRisk, fever, dataIssues };
}

/* -------------------------
   Submit Results
------------------------- */
async function submitResults(results) {
  const res = await fetch(`${BASE_URL}/submit-assessment`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY
    },
    body: JSON.stringify({
      high_risk_patients: results.highRisk,
      fever_patients: results.fever,
      data_quality_issues: results.dataIssues
    })
  });

  const response = await res.json();
  console.log("Assessment Results:", JSON.stringify(response, null, 2));
}

/* -------------------------
   Main Execution
------------------------- */
(async () => {
  const patients = await fetchPatients();
  const results = categorizePatients(patients);
  await submitResults(results);
})();
