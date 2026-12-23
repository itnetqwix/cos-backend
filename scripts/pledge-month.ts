import { closeMongo } from '../src/config/mongodb.js';
import { runPledgeMonthJob } from '../src/jobs/pledge-month.js';

runPledgeMonthJob()
  .then(async () => {
    await closeMongo();
  })
  .catch(async (error: unknown) => {
    console.log(
      JSON.stringify({
        event: 'pledge-month',
        result: 'failed',
        error: error instanceof Error ? error.message : 'Pledge month job failed',
      }),
    );
    await closeMongo();
    process.exitCode = 1;
  });
