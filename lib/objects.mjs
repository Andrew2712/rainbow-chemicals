import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
const local = () => resolve(process.env.UPLOAD_DIR || "uploads");
const bucket = () => process.env.R2_BUCKET;
let client;
function remote() {
  return (client ??= new S3Client({
    region: "auto",
    endpoint: process.env.R2_ENDPOINT,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  }));
}
export async function put(id, bytes, mime) {
  if (bucket())
    return remote().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: id,
        Body: bytes,
        ContentType: mime,
      }),
    );
  await mkdir(local(), { recursive: true });
  return writeFile(join(local(), id), bytes, { flag: "wx", mode: 0o600 });
}
export async function remove(id) {
  if (bucket())
    return remote().send(
      new DeleteObjectCommand({ Bucket: bucket(), Key: id }),
    );
  return unlink(join(local(), id));
}
export async function bytes(id) {
  if (!bucket()) return readFile(join(local(), id));
  const data = await remote().send(
    new GetObjectCommand({ Bucket: bucket(), Key: id }),
  );
  return Buffer.from(await data.Body.transformToByteArray());
}
export async function download(file, headers) {
  if (!bucket()) return new Response(await bytes(file.id), { headers });
  const url = await getSignedUrl(
    remote(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key: file.id,
      ResponseContentType: file.mime,
      ResponseContentDisposition: headers["Content-Disposition"],
      ResponseCacheControl: "private, no-store",
    }),
    { expiresIn: 300 },
  );
  return Response.redirect(url, 307);
}
