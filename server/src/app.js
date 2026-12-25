const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.use(
  helmet({
    // Used over plain http on the office network: don't force https for the page's files, don't send HSTS.
    contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } },
    hsts: false,
    crossOriginOpenerPolicy: false,
    originAgentCluster: false,
  })
);
app.use(cors({ origin: env.clientOrigin, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
if (env.nodeEnv !== 'test') app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));

// All data lives under /api so it never clashes with the website's own pages.
app.use('/api', routes);
app.use('/api', notFound);

// If the website has been built, serve it from this same program.
const hasWeb = fs.existsSync(path.join(env.webDir, 'index.html'));
if (hasWeb) {
  app.use(
    express.static(env.webDir, {
      setHeaders: (res, file) => {
        if (file.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );
  // Any other page address belongs to the website (it has its own routes), so send it the app.
  app.get(/^(?!\/api(\/|$)).*/, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(env.webDir, 'index.html'));
  });
} else {
  app.get('/', (req, res) => res.type('text').send('simplePMS is running, but the website has not been built yet. Run setup.bat.'));
}

app.use(notFound);
app.use(errorHandler);

module.exports = { app, hasWeb };
