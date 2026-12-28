package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"example.com/ads/part2/pb"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/timestamppb"
)

type logViewer struct {
	pb.UnimplementedLogViewerServer
}

func (*logViewer) GetServerInfo(context.Context, *pb.GetServerInfoRequest) (*pb.GetServerInfoResponse, error) {
	log.Print("GetServerInfo: returning service information")
	return &pb.GetServerInfoResponse{
		Name:        "Live Log Viewer",
		Version:     "1.0.0",
		Description: "Streams sample logs and acknowledges logs submitted by clients.",
	}, nil
}

func (*logViewer) WatchLogs(_ *pb.WatchLogsRequest, stream pb.LogViewer_WatchLogsServer) error {
	samples := []struct {
		level   pb.LogLevel
		message string
	}{
		{pb.LogLevel_LOG_LEVEL_INFO, "Application started"},
		{pb.LogLevel_LOG_LEVEL_INFO, "Connected to the database"},
		{pb.LogLevel_LOG_LEVEL_WARN, "Cache hit rate dropped below 80%"},
		{pb.LogLevel_LOG_LEVEL_ERROR, "Background job timed out"},
		{pb.LogLevel_LOG_LEVEL_INFO, "Background job recovered"},
	}

	ctx := stream.Context()
	for i, sample := range samples {
		if i > 0 {
			// Pace each log after the preceding send so entries arrive separately.
			timer := time.NewTimer(time.Second)
			select {
			case <-ctx.Done():
				timer.Stop()
				return status.FromContextError(ctx.Err()).Err()
			case <-timer.C:
			}
		}
		if err := ctx.Err(); err != nil {
			return status.FromContextError(err).Err()
		}

		entry := &pb.LogEntry{
			Timestamp: timestamppb.Now(),
			Level:     sample.level,
			Message:   sample.message,
		}
		if err := stream.Send(entry); err != nil {
			return err
		}
		log.Printf("WatchLogs: sent %d/%d: %s", i+1, len(samples), sample.message)
	}

	return nil
}

func (*logViewer) InteractiveLogs(stream pb.LogViewer_InteractiveLogsServer) error {
	type receivedLog struct {
		entry *pb.LogEntry
		err   error
	}

	ctx, cancel := context.WithCancel(stream.Context())
	defer cancel()
	received := make(chan receivedLog)

	// One goroutine receives entries while the handler sends responses.
	// Returning from the handler releases a receive blocked inside gRPC.
	go func() {
		defer close(received)
		for {
			entry, err := stream.Recv()
			select {
			case received <- receivedLog{entry: entry, err: err}:
			case <-ctx.Done():
				return
			}
			if err != nil {
				return
			}
		}
	}()

	var entryNumber uint64
	for result := range received {
		if errors.Is(result.err, io.EOF) {
			// The client half-closed after sending all of its entries.
			return nil
		}
		if result.err != nil {
			return result.err
		}

		entry := result.entry
		if err := validateEntry(entry); err != nil {
			return err
		}

		entryNumber++
		log.Printf("InteractiveLogs: received #%d [%s] %s", entryNumber, entry.GetLevel(), entry.GetMessage())
		if err := stream.Send(&pb.InteractiveLogResponse{
			EntryNumber: entryNumber,
			Kind:        pb.InteractiveResponseKind_INTERACTIVE_RESPONSE_KIND_ACK,
			Message:     "Log entry accepted.",
		}); err != nil {
			return err
		}

		switch entry.GetLevel() {
		case pb.LogLevel_LOG_LEVEL_WARN, pb.LogLevel_LOG_LEVEL_ERROR:
			if err := stream.Send(&pb.InteractiveLogResponse{
				EntryNumber: entryNumber,
				Kind:        pb.InteractiveResponseKind_INTERACTIVE_RESPONSE_KIND_ALERT,
				Message:     entry.GetMessage(),
			}); err != nil {
				return err
			}
			log.Printf("InteractiveLogs: sent alert for #%d", entryNumber)
		}
	}

	return status.FromContextError(ctx.Err()).Err()
}

func validateEntry(entry *pb.LogEntry) error {
	if err := entry.GetTimestamp().CheckValid(); err != nil {
		return status.Errorf(codes.InvalidArgument, "invalid log timestamp: %v", err)
	}
	switch entry.GetLevel() {
	case pb.LogLevel_LOG_LEVEL_INFO, pb.LogLevel_LOG_LEVEL_WARN, pb.LogLevel_LOG_LEVEL_ERROR:
	default:
		return status.Error(codes.InvalidArgument, "log level must be INFO, WARN, or ERROR")
	}
	if strings.TrimSpace(entry.GetMessage()) == "" {
		return status.Error(codes.InvalidArgument, "log message is required")
	}
	return nil
}

func main() {
	port := flag.Int("port", 50051, "local TCP port to listen on")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := serve(ctx, *port); err != nil {
		log.Fatal(err)
	}
}

func serve(ctx context.Context, port int) error {
	listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		return fmt.Errorf("listen on port %d: %w", port, err)
	}
	defer listener.Close()

	server := grpc.NewServer()
	pb.RegisterLogViewerServer(server, &logViewer{})

	go func() {
		<-ctx.Done()
		// Give active RPCs time to finish, then cancel any remaining streams.
		timer := time.AfterFunc(3*time.Second, server.Stop)
		defer timer.Stop()
		server.GracefulStop()
	}()

	log.Printf("Live Log Viewer listening on %s", listener.Addr())
	if err := server.Serve(listener); err != nil && !errors.Is(err, grpc.ErrServerStopped) {
		return fmt.Errorf("serve: %w", err)
	}
	return nil
}
