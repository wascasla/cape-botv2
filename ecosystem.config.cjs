module.exports = {
  apps: [
    {
      name: 'cape-bot-v2',
      script: 'backend/server.js',
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: 3001
      }
    }
  ]
};
