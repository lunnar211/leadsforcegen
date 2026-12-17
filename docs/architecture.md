# Architecture (lead pipeline)
One click -> preview scope (planLeadJob: geography x category x source
partitions, mandatory maxRecords, cap 500 partitions) -> async job
(lead_jobs/lead_job_steps, owner-run SQL) -> collect per partition
(Overpass registry sequential / stored DB / official search APIs) ->
normalize -> deterministic dedupe (source id, domain, phone,
name+address; merge history kept) -> classify (AI suggestions only,
aiFieldAllowed blocks invented contacts) -> quality review -> export
with provenance + OSM ODbL attribution. Phases: PLANNED..COMPLETED
with PAUSED/CANCELLED/FAILED; illegal transitions rejected.
Search request path remains synchronous for interactive queries and
uses the same Overpass registry + Gemini discovery.
