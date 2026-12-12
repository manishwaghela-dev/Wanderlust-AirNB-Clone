const crypto = require("crypto");

function getRazorpayCredentials() {
  const keyId = (process.env.RAZORPAY_KEY_ID || "").trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
  return { keyId, keySecret };
}

function isRazorpayConfigured() {
  const { keyId, keySecret } = getRazorpayCredentials();
  return Boolean(keyId && keySecret);
}

function getSandboxSecret() {
  return (process.env.RAZORPAY_SANDBOX_SECRET || process.env.SESSION_SECRET || "wanderlust-local-sandbox-key").trim();
}

async function createPaymentOrder({ bookingId, amountInr, receipt }) {
  const amountPaise = Math.round(Number(amountInr) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise < 100) {
    throw new Error("Booking total must be at least ₹1 to create a payment order.");
  }

  if (isRazorpayConfigured()) {
    const { keyId, keySecret } = getRazorpayCredentials();
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: "INR",
          receipt: String(receipt || bookingId).slice(0, 40),
          notes: { bookingId: String(bookingId) },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      const data = await res.json();
      if (!res.ok || !data.id) {
        const msg = data?.error?.description || "Failed to create Razorpay order.";
        throw new Error(msg);
      }

      return {
        orderId: data.id,
        amountPaise: data.amount,
        currency: data.currency || "INR",
        provider: "razorpay_test",
        keyId,
      };
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  // Local Sandbox Simulator mode (no real keys configured)
  const orderId = `order_sbx_${crypto.randomBytes(8).toString("hex")}`;
  return {
    orderId,
    amountPaise,
    currency: "INR",
    provider: "sandbox_simulator",
    keyId: "rzp_test_sandbox_local",
  };
}

function computeSignature(orderId, paymentId, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
}

function verifyPaymentSignature({ orderId, paymentId, signature, provider }) {
  if (!orderId || !paymentId || !signature) {
    return false;
  }

  let secret;
  if (provider === "razorpay_test") {
    const { keySecret } = getRazorpayCredentials();
    if (!keySecret) return false;
    secret = keySecret;
  } else {
    secret = getSandboxSecret();
  }

  const expected = computeSignature(String(orderId), String(paymentId), secret);
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(String(signature), "utf8");

  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function createSandboxPaymentPayload(orderId) {
  const paymentId = `pay_sbx_${crypto.randomBytes(8).toString("hex")}`;
  const signature = computeSignature(orderId, paymentId, getSandboxSecret());
  return {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  };
}

module.exports = {
  isRazorpayConfigured,
  createPaymentOrder,
  verifyPaymentSignature,
  createSandboxPaymentPayload,
  getRazorpayCredentials,
};
