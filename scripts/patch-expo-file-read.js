const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const root = path.join(__dirname, '..', 'node_modules', 'expo-file-system');
const file = path.join(root, 'android/src/main/java/expo/modules/filesystem/FileSystemFileHandle.kt');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const source = fs.readFileSync(file, 'utf8');
const original = 'length.coerceAtMost((fileChannel.size() - fileChannel.position()).toInt())';
const fixed = '(fileChannel.size() - fileChannel.position()).coerceIn(0L, length.toLong()).toInt()';

// Check the entire locked source, allowing only our own edit and CRLF conversion.
const pristine = source.replace(fixed, original).replaceAll('\r\n', '\n');
const digest = createHash('sha256').update(pristine).digest('hex');
if (version !== '19.0.24' || digest !== '13446c78e75f4fee5bbf4eca88236d505e356a1ae139e2452de981cb0239ca09') {
  throw new Error('Unexpected expo-file-system Android file handle. Review the read patch before installing.');
}
if (!source.includes(fixed)) {
  if (!source.includes(original)) throw new Error('Android file read expression not found.');
  fs.writeFileSync(file, source.replace(original, fixed));
}
