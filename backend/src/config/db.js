const mongoose = require('mongoose');
const env = require('./env');

async function connectDB() {
  if (!env.mongoUri) {
    console.error('\n[UniRide] MONGODB_URI is not set. Copy .env.example to .env and add your MongoDB connection string.\n');
    process.exit(1);
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.mongoUri);
  console.log(`[UniRide] MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`);
  // Make sure geo / TTL / unique indexes exist before serving traffic
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes().catch((e) => console.warn(`[index] ${m.modelName}: ${e.message}`))));
}

module.exports = connectDB;
