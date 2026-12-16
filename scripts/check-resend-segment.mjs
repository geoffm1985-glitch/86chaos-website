// Read-only configuration preflight. Never print credentials or subscriber data.
const segment=process.env.RESEND_LAUNCH_SEGMENT_ID;
if(segment){
  const key=process.env.RESEND_CONTACTS_API_KEY || process.env.RESEND_API_KEY;
  if(!key)throw new Error('Resend contact API key missing');
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(segment))throw new Error('Invalid Resend segment ID');
  let response;
  try {response=await fetch('https://api.resend.com/segments/'+encodeURIComponent(segment)+'/contacts?limit=1',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(10000)});}
  catch {throw new Error('Resend segment permission check could not connect');}
  if(!response.ok)throw new Error('Resend segment permission check HTTP '+response.status);
  console.log('PASS: Resend segment exists and contact-list access is authorized.');
}
