package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"example.com/ads/part3/internal/coordinator"
	"example.com/ads/part3/pb"
	"google.golang.org/grpc"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
func run() error {
	httpAddr := flag.String("http", "127.0.0.1:8080", "REST listen address")
	grpcAddr := flag.String("grpc", "127.0.0.1:50061", "membership gRPC listen address")
	size := flag.Uint64("range-size", 100000, "nonces per range")
	timeout := flag.Duration("heartbeat-timeout", 5*time.Second, "maximum heartbeat silence (at least 1ms)")
	flag.Parse()
	if *size == 0 || *timeout < time.Millisecond {
		return fmt.Errorf("range-size must be positive and timeout at least 1ms")
	}
	httpListener, err := net.Listen("tcp", *httpAddr)
	if err != nil {
		return err
	}
	defer httpListener.Close()
	grpcListener, err := net.Listen("tcp", *grpcAddr)
	if err != nil {
		return err
	}
	defer grpcListener.Close()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	c := coordinator.New(ctx, *size, *timeout)
	rpc := grpc.NewServer()
	pb.RegisterCoordinatorServer(rpc, c)
	web := &http.Server{Handler: c.Handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second}
	done := make(chan struct{})
	go func() { c.Run(); close(done) }()
	errs := make(chan error, 2)
	go func() { errs <- rpc.Serve(grpcListener) }()
	go func() { errs <- web.Serve(httpListener) }()
	log.Printf("coordinator http=%s grpc=%s range_size=%d", httpListener.Addr(), grpcListener.Addr(), *size)
	select {
	case <-ctx.Done():
	case err = <-errs:
	}
	stop()
	rpc.Stop()
	web.Close()
	<-done
	return err
}
