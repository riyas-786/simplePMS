const os = require('os');
const env = require('./config/env');
const connectDb = require('./config/db');
const { startJobs } = require('./jobs');
const { app, hasWeb } = require('./app');

(async () => {
  try {
    await connectDb();
  } catch (err) {
    console.error('\nCould not use the PostgreSQL database:', connectDb.explain(err));
    process.exit(1);
  }

  const server = app.listen(env.port, () => {
    console.log('\nsimplePMS is running.');
    console.log(`  On this computer:  http://localhost:${env.port}`);
    for (const list of Object.values(os.networkInterfaces())) {
      for (const i of list || []) {
        if (i.family === 'IPv4' && !i.internal) {
          console.log(`  From phones and computers on the same Wi-Fi:  http://${i.address}:${env.port}`);
        }
      }
    }
    if (!hasWeb) console.log('\n(The website is not built yet. Run setup.bat.)');
    console.log('');
    startJobs();
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\nPort ${env.port} is already in use. Is simplePMS already running in another window?`);
      process.exit(1);
    }
    throw err;
  });
})();
