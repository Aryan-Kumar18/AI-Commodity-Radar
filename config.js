// Public settings only. API keys are NOT here: they live on the Vercel server (api/ folder).
window.GOLDPULSE = {
  // Indian price estimate = international price x (1 + import duty) x (1 + GST).
  // Check the current rates and edit if they change.
  IMPORT_DUTY_PCT: 6,
  GST_PCT: 3
};
