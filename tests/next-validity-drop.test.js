import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SaleStore } from "../src/operations/sale-store.js";
import { SaleWorkflowEngine } from "../src/operations/workflow-engine.js";
import { canRunAction } from "../src/operations/access/areas.js";

// 22-dic: Vigencia puede dar de baja un expediente (se cancela con motivo, sin adeudo).
function fixture(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),"martcom-vdrop-"));const store=new SaleStore(path.join(dir,"sales.json"));return{store,workflow:new SaleWorkflowEngine(store)}}
function readyForValidity(workflow){const sale=workflow.openAuthorizedSale({conversation_id:911,customer:{nombre:"Cliente Prueba",curp:"CURP",nss:"NSS"},sale:{plan:"plan_1",precio:1100,authorized:true},documents:{files:[{id:"ine",type:"ine",name:"INE.pdf"},{id:"csf",type:"csf",name:"CSF.pdf"}]}});workflow.completeCapture(sale.sale_id);for(const key of["datos","alta","documentos","revision_final"])workflow.setValidationCheck(sale.sale_id,key,true,{by:"Validador"});return workflow.mustGet(sale.sale_id)}

test("Vigencia da de baja: pasa a Cancelados con el motivo, desde espera o incidencia", () => {
  const { workflow } = fixture();
  const a = readyForValidity(workflow);
  const dropped = workflow.dropInValidity(a.sale_id, { reason: "El cliente ya no quiso continuar", by: "Operador Vigencia" });
  assert.equal(dropped.status, "cancelled");
  assert.equal(dropped.queue, "cancelled");
  assert.match(dropped.cancellation.reason, /^Baja en Vigencia: El cliente ya no quiso continuar/);
  assert.equal(dropped.cancellation.from_queue, "validity");
  const b = readyForValidity(workflow);
  workflow.reportValidityIssue(b.sale_id, { reason: "IMSS no refleja el alta", by: "Vigencia" });
  assert.equal(workflow.dropInValidity(b.sale_id, { reason: "Alta rechazada" }).status, "cancelled");
});

test("la baja de Vigencia exige motivo y solo aplica a expedientes en Vigencia", () => {
  const { workflow } = fixture();
  const a = readyForValidity(workflow);
  assert.throws(() => workflow.dropInValidity(a.sale_id, { reason: "  " }), /motivo/i);
  workflow.confirmValidity(a.sale_id, { document_name: "vigencia.pdf", by: "Vigencia" });
  assert.throws(() => workflow.dropInValidity(a.sale_id, { reason: "x" }), /Vigencia/);
});

test("el botón lo usa Vigencia (y Supervisión/Admin), no Captura", () => {
  assert.equal(canRunAction({ areas: ["vigencia"] }, "validity/drop"), true);
  assert.equal(canRunAction({ areas: ["supervision"] }, "validity/drop"), true);
  assert.equal(canRunAction({ areas: ["captura"] }, "validity/drop"), false);
});
