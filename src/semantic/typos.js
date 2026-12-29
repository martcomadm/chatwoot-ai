// Faltas de ortografía frecuentes de los clientes que impedían reconocer la pregunta
// (casos reales 21-oct: "cuales son los rekisitos", "cómo funsiona", "k nesesitamos",
// "Solopara servisiomedico"). Solo palabras completas y sin ambigüedad.
const FIXES = [
  [/\b(?:rekisitos?|requicitos?|recuisitos?|requisistos?|resquisitos?|requesitos?|requicito)\b/gi, "requisitos"],
  [/\bfun[sz]iona\b/gi, "funciona"],
  [/\bfun[sz]ionan\b/gi, "funcionan"],
  [/\bne[sc]e[sc]it(o|as|a|amos|an)\b/gi, "necesit$1"],
  [/\bservi[sz]io(s)?\b/gi, "servicio$1"],
  [/\bservisiomedico\b/gi, "servicio medico"],
  [/\bsolopara\b/gi, "solo para"],
  [/\bmensualida\b/gi, "mensualidad"],
  [/\blamensualida[d]?\b/gi, "la mensualidad"],
  [/\b(?:kuanto|quanto)\b/gi, "cuanto"],
  [/\bdevaja\b/gi, "de baja"],
  [/\bk\b(?=\s+(?:necesit|nesesit|ocup|incluye|cuesta|es|hay|tengo|debo|documentos))/gi, "que"],
  [/\bxq\b|\bporke\b|\bporq\b/gi, "porque"],
  // Casos reales 23 al 26-oct: "Cuando cuesta", "onararios", "Gravias igualmente", "No grscias",
  // "x cuánto tiempo tendría q cotizar", "pencion".
  [/\bcuando (cuesta|cobran|sale|vale|seria el costo)\b/gi, "cuanto $1"],
  [/\b(?:h?onorarios|onorarios|onararios|honararios)\b/gi, "honorarios"],
  [/\b(?:gravias|grscias|grasias|graciaz|grax|gracia)\b/gi, "gracias"],
  [/\bx\b(?=\s+(?:cu[aá]nto|favor|fa|el|la|mes|semana|tiempo|que))/gi, "por"],
  [/\bq\b(?=\s+(?:cotizar|tener|pagar|hacer|aser|debo|tengo|necesito|es|implica|incluye|cuesta|onda))/gi, "que"],
  [/\bpen[cs]i[oó][nm]\b/gi, "pensión"],
  // "k presios tiene", "kisiera" (caso real 1-nov: se le pidió el nombre en vez de darle el precio).
  [/\b(?:presios?|precioz)\b/gi, "precios"],
  [/\bk(?=\s+(?:precios?|costo|cuesta|sale|vale)\b)/gi, "que"],
  [/\bkisiera\b/gi, "quisiera"],
  [/\bpen[cs]ionarme\b/gi, "pensionarme"],
  // 7-dic (#12843, #12735): "Todabia cuento con imss", "mi antiguo NNS".
  [/\btodabia\b/gi, "todavia"],
  // 7-dic (#12875): "estoy solitando mi pensión… asta que me llegue".
  [/\bsoli(?:t|ct)ando\b/gi, "solicitando"],
  [/\bNNS\b/g, "NSS"],
  // 8-dic (#12908, #12952): "Estoy citizando actualmente", "quiero saver cuantas semanas", "cotisadas".
  [/\bci?tizando\b/gi, "cotizando"],
  [/\bsaver\b/gi, "saber"],
  [/\bcoti[sz]ad(a|o)s\b/gi, "cotizad$1s"],
  // 4-dic (#12737, #12754): ".cuado.niegatiba.la.pesion… que asemo para pesionar", "para pensinarme".
  [/\bpesi[oó][nm]\b/gi, "pensión"],
  [/\b(?:pesionar|pensinar|pencionar|pesinar)(me|se|nos)?\b/gi, "pensionar$1"],
  [/\bnie?gatib?v?a\b/gi, "negativa"],
  [/\bcuado\b(?=\s+(?:me|te|se|la|el|lo|ya|no|tengo|empiezo|inicio|pago|niegan|negativa))/gi, "cuando"],
  [/\b(?:i fonavit|imfonavit|infonavid|infonabit|imfonabit)\b/gi, "infonavit"],
  // "Solo servicuo", "Solo segurk medici" (caso real 27-oct).
  [/\bservic[uj]o\b/gi, "servicio"],
  [/\bsegur[ko]\s+medic[io]\b/gi, "seguro medico"],
];

export function fixCommonTypos(text = "") {
  let value = String(text || "");
  for (const [re, to] of FIXES) value = value.replace(re, to);
  return value;
}
