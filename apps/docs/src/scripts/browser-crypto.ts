// The part of node:crypto that Refract's analyzers use, for the page that runs
// them in the browser: createHash with SHA-1 or SHA-256, on text, to hex. The
// browser's own crypto.subtle only answers asynchronously, and the analyzers
// hash as they go. astro.config.mjs puts this in place of node:crypto in the
// site's browser scripts. tests/try.test.ts checks it against node:crypto.

const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

/** The message as 32-bit words, padded to whole 16-word blocks. */
function words(text: string): Uint32Array {
	const bytes = new TextEncoder().encode(text);
	const out = new Uint32Array((((bytes.length + 8) >> 6) + 1) * 16);
	for (let i = 0; i < bytes.length; i++)
		out[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
	out[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
	out[out.length - 2] = Math.floor(bytes.length / 0x20000000);
	out[out.length - 1] = bytes.length << 3;
	return out;
}

function sha1(text: string): Uint32Array {
	const message = words(text);
	const h = Uint32Array.of(
		0x67452301,
		0xefcdab89,
		0x98badcfe,
		0x10325476,
		0xc3d2e1f0,
	);
	const w = new Int32Array(80);
	for (let block = 0; block < message.length; block += 16) {
		for (let i = 0; i < 80; i++)
			w[i] =
				i < 16
					? message[block + i]
					: rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
		let [a, b, c, d, e] = h;
		for (let i = 0; i < 80; i++) {
			const [f, k] =
				i < 20
					? [(b & c) | (~b & d), 0x5a827999]
					: i < 40
						? [b ^ c ^ d, 0x6ed9eba1]
						: i < 60
							? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc]
							: [b ^ c ^ d, 0xca62c1d6];
			const next = (rotl(a, 5) + f + e + k + w[i]) | 0;
			e = d;
			d = c;
			c = rotl(b, 30);
			b = a;
			a = next;
		}
		h[0] += a;
		h[1] += b;
		h[2] += c;
		h[3] += d;
		h[4] += e;
	}
	return h;
}

// SHA-256's constants: the first 32 bits of the fractional parts of the square
// roots of the first 8 primes, and of the cube roots of the first 64.
const K = new Uint32Array(64);
const H256 = new Uint32Array(8);
for (let n = 2, found = 0; found < 64; n++) {
	let prime = true;
	for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
	if (!prime) continue;
	const fraction = (root: number) => (root - Math.floor(root)) * 2 ** 32;
	if (found < 8) H256[found] = fraction(Math.sqrt(n));
	K[found++] = fraction(Math.cbrt(n));
}

function sha256(text: string): Uint32Array {
	const message = words(text);
	const h = H256.slice();
	const w = new Int32Array(64);
	for (let block = 0; block < message.length; block += 16) {
		const s = Int32Array.from(h);
		for (let i = 0; i < 64; i++) {
			if (i < 16) w[i] = message[block + i];
			else {
				const x = w[i - 15];
				const y = w[i - 2];
				const s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
				const s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
				w[i] = w[i - 16] + s0 + w[i - 7] + s1;
			}
			const [a, b, c, d, e, f, g, last] = s;
			const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
			const t1 = (last + s1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
			const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
			s.copyWithin(1, 0, 7);
			s[4] = d + t1;
			s[0] = t1 + t2;
		}
		for (let i = 0; i < 8; i++) h[i] += s[i];
	}
	return h;
}

export function createHash(algorithm: string) {
	const hash = { sha1, sha256 }[algorithm];
	if (!hash) throw new Error(`No ${algorithm} in the browser`);
	let text = "";
	const self = {
		update(part: string) {
			text += part;
			return self;
		},
		digest(encoding: "hex") {
			if (encoding !== "hex") throw new Error("Only hex in the browser");
			return Array.from(hash(text), (n) =>
				n.toString(16).padStart(8, "0"),
			).join("");
		},
	};
	return self;
}

// Signing and checking bundles isn't offered on the site.
const missing = () => {
	throw new Error("Not available in the browser");
};

export {
	missing as createPrivateKey,
	missing as createPublicKey,
	missing as sign,
	missing as verify,
};
