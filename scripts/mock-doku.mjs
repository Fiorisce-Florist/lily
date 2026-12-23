import http from "node:http";
const orders = new Map();
http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    res.setHeader("content-type", "application/json");
    if (req.method === "POST" && req.url === "/checkout/v1/payment") {
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const uncertain = body.order.line_items.some((i) => i.name.includes("Uncertain"));
      orders.set(body.order.invoice_number, { status: "PENDING", amount: body.order.amount });
      if (uncertain) {
        res.statusCode = 500;
        res.end("{}");
        return;
      }
      res.end(
        JSON.stringify({
          response: {
            payment: {
              url: `https://sandbox.doku.com/mock/${body.order.invoice_number}`,
              token_id: body.order.invoice_number,
            },
          },
        })
      );
      return;
    }
    const id = decodeURIComponent(req.url?.split("/").at(-1) ?? "");
    const order = orders.get(id);
    if (!order) {
      res.statusCode = 404;
      res.end("{}");
      return;
    }
    res.end(
      JSON.stringify({
        order: { invoice_number: id, amount: order.amount },
        transaction: { status: order.status },
        channel: { id: "QRIS" },
      })
    );
  })
  .listen(3099, "127.0.0.1");
