export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json; charset=utf-8",
        },
      });

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return json({
        success: true,
        name: "Go Chat Server",
        version: "1.0.0",
        message: "Go Chat 后端运行正常",
      });
    }

    if (url.pathname === "/api/status" && request.method === "GET") {
      return json({
        success: true,
        database: "待连接",
        realtime: "待配置",
        ai: "待配置",
      });
    }

    return json({
      success: false,
      message: "接口不存在",
    }, 404);
  },
};
