import assert from 'node:assert';
import { buildCsv } from '../src/lib/csv.ts';
import { rupeesInWords } from '../src/lib/rupees.ts';

const csv = buildCsv([
  { Name: 'सुनीता, Pune', Phone: '+91 98', Note: '=1+1', Net: -200, Text: 'say "hi"' },
]);
assert.equal(
  csv,
  '\ufeffName,Phone,Note,Net,Text\r\n"सुनीता, Pune",\'+91 98,\'=1+1,-200,"say ""hi"""'
);
assert.equal(buildCsv([]), '\ufeff');

assert.equal(rupeesInWords(0), 'Rupees Zero Only');
assert.equal(rupeesInWords(41_205), 'Rupees Forty One Thousand Two Hundred Five Only');
assert.equal(rupeesInWords(1_00_00_019), 'Rupees One Crore Nineteen Only');
console.log('Export checks passed');
