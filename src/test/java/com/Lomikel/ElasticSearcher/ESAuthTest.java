package com.Lomikel.ElasticSearcher;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicBoolean;

/** Loopback only. Run in a clean environment with disposable test inputs. */
public class ESAuthTest {
  public static void main(String[] args) throws Exception {
    String user = System.getenv("FINK_ES_USER");
    String password = System.getenv("FINK_ES_PASSWORD");
    String expected = user == null ? null : "Basic " + Base64.getEncoder().encodeToString(
        (user + ":" + password).getBytes(StandardCharsets.UTF_8));
    AtomicBoolean matched = new AtomicBoolean();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", exchange -> {
      matched.set(java.util.Objects.equals(expected, exchange.getRequestHeaders().getFirst("Authorization")));
      byte[] body = "{\"count\":1}".getBytes(StandardCharsets.UTF_8);
      exchange.sendResponseHeaders(200, body.length);
      exchange.getResponseBody().write(body);
      exchange.close();
    });
    server.createContext("/redirect", exchange -> {
      exchange.getResponseHeaders().set("Location", "/unexpected");
      exchange.sendResponseHeaders(302, -1);
      exchange.close();
    });
    server.start();
    try {
      ESClient client = new ESClient("http://127.0.0.1:" + server.getAddress().getPort());
      client.size("test");
      if (!matched.get()) throw new AssertionError("Unexpected authentication");
      if (user != null) {
        // Construction only: no calls to the survey servers.
        for (String host : new String[]{"134.158.243.139", "157.136.253.253"}) {
          String site = "http://" + host + ":24499";
          ESClient direct = new ESClient(site);
          java.lang.reflect.Field endpoint = ESClient.class.getDeclaredField("_url");
          endpoint.setAccessible(true);
          if (!site.equals(endpoint.get(direct))) throw new AssertionError("Rewrote site endpoint");
          try {
            new ESClient("http://" + host + ":24498");
            throw new AssertionError("Unexpected site port accepted");
          } catch (IllegalArgumentException rejected) { }
        }
        matched.set(false);
        try {
          com.Lomikel.Utils.SmallHttpClient.get("http://127.0.0.1:" + server.getAddress().getPort() + "/redirect",
              java.util.Map.of("Authorization", expected));
          throw new AssertionError("Followed authenticated redirect");
        } catch (com.Lomikel.Utils.LomikelException rejected) { }
        if (matched.get()) throw new AssertionError("Forwarded credentials");
        try {
          new ESClient("http://example.invalid:9200");
          throw new AssertionError("Unsafe transport accepted");
        } catch (IllegalArgumentException expectedFailure) { }
      }
    } finally { server.stop(0); }
  }
}