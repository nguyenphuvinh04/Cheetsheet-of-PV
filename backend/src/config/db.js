const mongoose = require('mongoose');

async function connectDb(mongoUri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 3000,
    connectTimeoutMS: 3000,
  });
}

module.exports = { connectDb };
