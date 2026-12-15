const fs=require('node:fs');
const original=fs.readFileSync;
let hit=false;
const faults={
 F1:{suffix:'src/components/region-lab/region-lab.tsx',pattern:/      skipLoadKeyRef\.current = nextKey;\r?\n      setLoaded\(nextKey\);/,replacement:'      // review-only restored delayed-save overwrite'},
 F2:{suffix:'src/lib/region-lab/contract.ts',pattern:'const res = schema.safeParse(properties);',replacement:'const res = { success: true as const, data: properties };'},
 F3:{suffix:'src/components/region-lab/properties-panel.tsx',pattern:/ && p\.version === selectedNode\.profileVersion/g,replacement:''},
 F4:{suffix:'src/lib/region-lab/editor-model.ts',pattern:/return buf\.dirty \|\| buf\.parseError !== null \|\| buf\.validationErrors\.length > 0;/,replacement:'return false;'}
};
const spec=faults[process.env.SF_M2_FAULT];if(!spec)throw Error('UNKNOWN_REVIEW_FAULT');
fs.readFileSync=function(p,...args){const value=original.call(this,p,...args);if(typeof p==='string'&&p.replaceAll('\\','/').endsWith(spec.suffix)&&typeof value==='string'){
 const next=value.replace(spec.pattern,spec.replacement);if(next===value)throw Error('REVIEW_FAULT_ANCHOR_MISSING:'+process.env.SF_M2_FAULT);if(!hit)console.error('REVIEW_FAULT_APPLIED:'+process.env.SF_M2_FAULT);hit=true;return next;
}return value;};
