export default process.env.BEST26_NEXT_PRODUCTION==="1"?{distDir:".work-tmp/next-hq111-production"}:
 process.env.BEST26_HQ96_COMBINED==="1"?{distDir:process.env.BEST26_HQ96_OFFLINE==="1"?
 ".work-tmp/next-hq96-combined":".work-tmp/next-hq96-combined-20493"}:
 process.env.BEST26_SUBMISSION_AUDIT_CASES?{distDir:".work-tmp/next-submission-audit"}:
 process.env.BEST26_HQ93_AUTH==="1"&&process.env.BEST26_FINAL_LOCAL==="1"?{distDir:".work-tmp/next-final-local-20493"}:
 process.env.BEST26_HQ93_AUTH==="1"?{distDir:".work-tmp/next-hq93-auth"}:
 process.env.BEST26_SUBMISSION_TEST==="1"?{distDir:".work-tmp/next-submission-test"}:
 process.env.BEST26_HQ48_PREVIEW==="1"?{distDir:".work-tmp/next-hq48"}:
 process.env.BEST26_HQ50_PREVIEW==="1"?{distDir:".work-tmp/next-hq50"}:{};
