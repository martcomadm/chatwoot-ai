// 9-dic: costos unitarios que el IMSS cobra a personas no derechohabientes (sin afiliación), vigentes desde el
// 1 de enero de 2027. Fuente: Acuerdo ACDO.AS3.HCT.241126/350.P.DF del Consejo Técnico del IMSS, publicado en el
// DOF el 8 de diciembre de 2026 (Anexo 1). Si el IMSS publica otros costos, se actualizan aquí y en un solo lugar.
export const IMSS_UNINSURED_COSTS = Object.freeze({
  since: "1 de enero de 2027",
  family_medicine: 1441, // consulta de medicina familiar (primer nivel)
  dental: 1107, // atención dental (estomatología)
  specialty_2nd: 1955, // consulta de especialidad, segundo nivel
  specialty_3rd: 3044, // consulta de especialidad, tercer nivel
});

const money = n => `$${Number(n).toLocaleString("en-US")}`;
const c = IMSS_UNINSURED_COSTS;

export const IMSS_UNINSURED_COSTS_TEXT = `A partir del ${c.since}, si no estás afiliado, el IMSS cobra por cada atención: consulta de medicina familiar ${money(c.family_medicine)}, atención dental ${money(c.dental)}, consulta de especialidad ${money(c.specialty_2nd)} (segundo nivel) o ${money(c.specialty_3rd)} (tercer nivel).`;

export const IMSS_EMERGENCY_TEXT = "En una emergencia, aunque no estés afiliado, puedes acudir a urgencias: ahí te valoran y te estabilizan, pero después el IMSS puede cobrarte los gastos de esa atención.";

// Frase corta para comparar contra la mensualidad (objeción de precio).
export const IMSS_PRICE_COMPARISON = `Como referencia, a partir del ${c.since} el IMSS cobra ${money(c.family_medicine)} por una sola consulta de medicina familiar a quien no está afiliado (y ${money(c.specialty_2nd)} una de especialidad); con el plan tienes la atención del IMSS por tu mensualidad.`;
