const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
// Real browser traffic only: no route interception, fixture auth bypass or backend mocks.
async function regionBrowserJourney(page, settings) {
  const { expect }=settings.playwright, errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(30000);assert.equal(typeof settings.beforeCancel,'function');assert.equal(typeof settings.afterCancel,'function');
  await page.goto(settings.origin+'/login',{timeout:60000});
  await page.getByLabel('Email',{exact:true}).fill(settings.email);
  await page.getByLabel('Password',{exact:true}).fill(settings.password);
  await page.getByRole('button',{name:'Log in',exact:true}).click();
  await page.waitForURL('**/dashboard',{timeout:60000});
  await page.goto(settings.origin+'/region-lab/experiments');
  await page.getByLabel('Name',{exact:true}).fill(settings.name);
  const creation=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/region-lab/experiments');
  await page.getByRole('button',{name:'Create private experiment',exact:true}).click();
  const created=await creation;assert.equal(created.status(),201);const experiment=(await created.json()).data;assert.match(experiment.id,/^[a-f0-9-]{36}$/);
  await page.waitForURL('**/region-lab/experiments/'+experiment.id);
  await expect(page.getByRole('region',{name:'Interactive regional architecture canvas'})).toBeVisible();
  await page.getByRole('tab',{name:'Policies (V2)'}).click();
  await page.getByRole('button',{name:'Upgrade draft to V2',exact:true}).click();
  const saved=page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname==='/v1/region-lab/experiments/'+experiment.id);
  await page.getByRole('button',{name:'Save revision',exact:true}).click();
  const saveResponse=await saved;assert.equal(saveResponse.status(),200);const version=(await saveResponse.json()).data;assert.equal(version.scenario.schemaVersion,2);
  await page.reload();await expect(page.getByRole('button',{name:'Run saved revision',exact:true})).toBeEnabled();
  await expect(page.getByText(/schemaVersion 2/).first()).toBeVisible();
  const accepted=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/region-lab/experiments/'+experiment.id+'/runs');
  await page.getByRole('button',{name:'Run saved revision',exact:true}).click();
  const response=await accepted;assert.equal(response.status(),202);const first=(await response.json()).data.run;
  await page.waitForURL('**/region-lab/runs/'+first.id);
  await expect(page.getByRole('button',{name:'Download JSON',exact:true})).toBeEnabled({timeout:90000});
  await page.getByRole('link',{name:'Back to experiment',exact:true}).click();await expect(page.getByRole('button',{name:'Run saved revision',exact:true})).toBeEnabled();
  const secondAccepted=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/region-lab/experiments/'+experiment.id+'/runs');await page.getByRole('button',{name:'Run saved revision',exact:true}).click();const secondResponse=await secondAccepted;assert.equal(secondResponse.status(),202);const run=(await secondResponse.json()).data.run;await page.waitForURL('**/region-lab/runs/'+run.id);await expect(page.getByRole('button',{name:'Download JSON',exact:true})).toBeEnabled({timeout:90000});
  for(const [label,file]of [['Download JSON','region-run.json'],['Download PDF','region-run.pdf']]){const downloading=page.waitForEvent('download');await page.getByRole('button',{name:label,exact:true}).click();const download=await downloading;assert.equal(await download.failure(),null);const destination=path.join(settings.output,file);await download.saveAs(destination);assert.ok((await fs.stat(destination)).size<=16*1024*1024);const bytes=await fs.readFile(destination);assert.ok(bytes.length>0);if(file.endsWith('.pdf'))assert.equal(bytes.subarray(0,5).toString(),'%PDF-');else { const exported=JSON.parse(bytes.toString());assert.equal(exported.format,'stressforge-region-export-v2');assert.equal(exported.run.id,run.id);assert.equal(exported.snapshot.scenario.schemaVersion,2);assert.doesNotMatch(bytes.toString(),/lease_token|password_hash|accessToken/); }}
  await page.getByLabel('Other run UUID',{exact:true}).fill(first.id);await page.getByLabel('Right scenario').selectOption('baseline');
  const comparing=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/region-lab/runs/'+run.id+'/compare');
  await page.getByRole('button',{name:'Compare saved results',exact:true}).click();
  const comparison=await comparing;assert.equal(comparison.status(),200);const compared=(await comparison.json()).data;assert.equal(compared.comparable,true);assert.equal(compared.left.runId,run.id);assert.equal(compared.right.runId,first.id);
  await page.screenshot({path:path.join(settings.output,'region-v2-real-auth.png'),fullPage:true,animations:'disabled'});
  await page.getByRole('link',{name:'Back to experiment',exact:true}).click();await expect(page.getByRole('button',{name:'Run saved revision',exact:true})).toBeEnabled();let cancelled;
  await settings.beforeCancel();try{const pending=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/region-lab/experiments/'+experiment.id+'/runs');await page.getByRole('button',{name:'Run saved revision',exact:true}).click();const r=await pending;assert.equal(r.status(),202);cancelled=(await r.json()).data.run;assert.equal(cancelled.status,'queued');await page.waitForURL('**/region-lab/runs/'+cancelled.id);const stopping=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/region-lab/runs/'+cancelled.id+'/cancel');await page.getByRole('button',{name:'Cancel run',exact:true}).click();const stopped=await stopping;assert.equal(stopped.status(),200);assert.equal((await stopped.json()).data.status,'cancelled');await expect(page.getByText('cancelled',{exact:true}).first()).toBeVisible();}finally{await settings.afterCancel();}
  await page.goto(settings.origin+'/dashboard');await expect(page.getByRole('heading',{name:/Welcome/})).toBeVisible();
  assert.deepEqual(errors,[]);
  return {experimentId:experiment.id,runId:run.id,firstRunId:first.id,cancelledRunId:cancelled.id,cancelled:true,completedRuns:2,schemaVersion:2,savedRevision:version.revision,realLogin:true,canvasVisible:true,reopened:true,exports:['JSON','PDF'],comparison:true,pageErrors:errors};
}
module.exports={regionBrowserJourney};
