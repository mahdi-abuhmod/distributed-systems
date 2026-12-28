package main

import (
	"context"
	"crypto/rand"
	"flag"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"syscall"
	"time"

	"example.com/ads/part3/internal/worker"
	"example.com/ads/part3/pb"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
func run() error {
	id := flag.String("id", "", "worker ID (unique per process, generated if omitted)")
	addr := flag.String("listen", "127.0.0.1:0", "gRPC search listener")
	advertised := flag.String("advertise", "", "worker host:port reachable by coordinator (defaults to listener)")
	target := flag.String("coordinator", "127.0.0.1:50061", "coordinator gRPC address")
	heartbeat := flag.Duration("heartbeat", time.Second, "membership heartbeat interval")
	progress := flag.Duration("progress", 250*time.Millisecond, "stream progress interval")
	flag.Parse()
	if *heartbeat <= 0 || *progress <= 0 {
		return fmt.Errorf("heartbeat and progress must be positive")
	}
	session := rand.Text()
	if *id == "" {
		*id = session
	}
	l, err := net.Listen("tcp", *addr)
	if err != nil {
		return err
	}
	defer l.Close()
	if *advertised == "" {
		*advertised = l.Addr().String()
	}
	conn, err := grpc.NewClient(*target, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return err
	}
	defer conn.Close()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	rpc := grpc.NewServer()
	pb.RegisterWorkerServer(rpc, &worker.Server{ID: *id, Session: session, ProgressInterval: *progress})
	reg := &pb.Registration{Identity: &pb.WorkerIdentity{WorkerId: *id, Session: session}, Address: *advertised}
	done := make(chan struct{})
	go func() { worker.Maintain(ctx, pb.NewCoordinatorClient(conn), reg, *heartbeat); close(done) }()
	go func() { <-ctx.Done(); rpc.Stop() }()
	log.Printf("worker=%s pid=%d listening=%s", *id, os.Getpid(), l.Addr())
	err = rpc.Serve(l)
	stop()
	<-done
	if err == grpc.ErrServerStopped {
		return nil
	}
	return err
}
