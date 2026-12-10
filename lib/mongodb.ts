import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI as string;

if (!uri) {
  throw new Error(
    'La variable de entorno "MONGODB_URI" no está definida. Agrégala a tu archivo .env.local'
  );
}

const options = {};

let client: MongoClient;
let clientPromise: Promise<MongoClient>;

// En desarrollo se usa una variable global para preservar el cliente
// entre recargas de módulos causadas por HMR (Hot Module Replacement).
// En producción se crea un cliente nuevo.
declare global {
  // eslint-disable-next-line no-var
  var _mongoClientPromise: Promise<MongoClient> | undefined;
}

if (process.env.NODE_ENV === "development") {
  if (!global._mongoClientPromise) {
    client = new MongoClient(uri, options);
    global._mongoClientPromise = client.connect();
  }
  clientPromise = global._mongoClientPromise;
} else {
  client = new MongoClient(uri, options);
  clientPromise = client.connect();
}

export default clientPromise;
