package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"example.com/ads/part2/pb"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/protobuf/types/known/timestamppb"
)

func main() {
	address := flag.String("addr", "127.0.0.1:50051", "server address (host:port)")
	flag.Parse()

	signals, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, cancel := context.WithTimeout(signals, 15*time.Second)
	defer cancel()

	if err := run(ctx, *address); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, address string) error {
	conn, err := grpc.NewClient(address, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return fmt.Errorf("create gRPC client: %w", err)
	}
	defer conn.Close()
	client := pb.NewLogViewerClient(conn)

	fmt.Println("=== GetServerInfo (unary) ===")
	info, err := client.GetServerInfo(ctx, &pb.GetServerInfoRequest{})
	if err != nil {
		return fmt.Errorf("GetServerInfo: %w", err)
	}
	fmt.Printf("%s v%s\n%s\n", info.GetName(), info.GetVersion(), info.GetDescription())

	fmt.Println("\n=== WatchLogs (server streaming) ===")
	if err := watchLogs(ctx, client); err != nil {
		return fmt.Errorf("WatchLogs: %w", err)
	}

	fmt.Println("\n=== InteractiveLogs (bidirectional streaming) ===")
	if err := interactiveLogs(ctx, client); err != nil {
		return fmt.Errorf("InteractiveLogs: %w", err)
	}
	return nil
}

func watchLogs(ctx context.Context, client pb.LogViewerClient) error {
	stream, err := client.WatchLogs(ctx, &pb.WatchLogsRequest{})
	if err != nil {
		return err
	}

	start := time.Now()
	count := 0
	for {
		entry, err := stream.Recv()
		if errors.Is(err, io.EOF) {
			fmt.Printf("WatchLogs complete (%d entries).\n", count)
			return nil
		}
		if err != nil {
			return err
		}

		count++
		fmt.Printf("RECV +%5.2fs %s [%s] %s\n",
			time.Since(start).Seconds(),
			entry.GetTimestamp().AsTime().Format(time.RFC3339Nano),
			levelName(entry.GetLevel()), entry.GetMessage())
	}
}

func interactiveLogs(ctx context.Context, client pb.LogViewerClient) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stream, err := client.InteractiveLogs(ctx)
	if err != nil {
		return err
	}

	// Send and half-close on one goroutine while the main goroutine receives.
	// A send-side EOF leaves the final RPC status for Recv to read.
	sendDone := make(chan error, 1)
	go func() {
		err := sendLogs(stream)
		if err != nil && !errors.Is(err, io.EOF) {
			cancel()
		}
		sendDone <- err
	}()

	receiveErr := receiveResponses(stream)
	cancel()
	sendErr := <-sendDone
	if receiveErr != nil {
		return receiveErr
	}
	if sendErr != nil {
		return fmt.Errorf("send log entries: %w", sendErr)
	}
	fmt.Println("InteractiveLogs complete.")
	return nil
}

func sendLogs(stream pb.LogViewer_InteractiveLogsClient) error {
	entries := []struct {
		level   pb.LogLevel
		message string
	}{
		{pb.LogLevel_LOG_LEVEL_INFO, "Client worker started"},
		{pb.LogLevel_LOG_LEVEL_WARN, "Worker queue is nearly full"},
		{pb.LogLevel_LOG_LEVEL_ERROR, "Worker could not save a result"},
		{pb.LogLevel_LOG_LEVEL_INFO, "Worker retried successfully"},
	}

	for i, entry := range entries {
		if i > 0 {
			timer := time.NewTimer(400 * time.Millisecond)
			select {
			case <-stream.Context().Done():
				timer.Stop()
				return stream.Context().Err()
			case <-timer.C:
			}
		}

		fmt.Printf("SEND #%d [%s] %s\n", i+1, levelName(entry.level), entry.message)
		if err := stream.Send(&pb.LogEntry{
			Timestamp: timestamppb.Now(),
			Level:     entry.level,
			Message:   entry.message,
		}); err != nil {
			return err
		}
	}

	return stream.CloseSend()
}

func receiveResponses(stream pb.LogViewer_InteractiveLogsClient) error {
	for {
		response, err := stream.Recv()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}

		kind := strings.TrimPrefix(response.GetKind().String(), "INTERACTIVE_RESPONSE_KIND_")
		fmt.Printf("RECV %s #%d %s\n", kind, response.GetEntryNumber(), response.GetMessage())
	}
}

func levelName(level pb.LogLevel) string {
	return strings.TrimPrefix(level.String(), "LOG_LEVEL_")
}
