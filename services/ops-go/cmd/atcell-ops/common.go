package main

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"time"
)

// catat meniru fungsi catat() di kedua skrip shell: satu baris
// "<waktu UTC> <level> <pesan>" ke berkas log, dan diteruskan ke syslog
// lewat logger(1) bila tersedia. Level dipakai langsung sebagai level
// syslog (info/warning/alert/error) supaya isi berkas dan journal bisa
// dicari dengan kata yang sama seperti versi shell.
type lineLogger struct {
	logPath string
	tag     string // tag syslog, mis. atcell-watchdog
	sink    io.Writer
	syslog  bool
}

func (l *lineLogger) catat(level, message string) {
	line := fmt.Sprintf("%s %s %s\n", time.Now().UTC().Format("20060102T150405Z"), level, message)
	if l.sink != nil {
		_, _ = io.WriteString(l.sink, line)
	}
	if l.logPath != "" {
		if f, err := os.OpenFile(l.logPath, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
			_, _ = io.WriteString(f, line)
			_ = f.Close()
		}
	}
	if l.syslog {
		if path, err := exec.LookPath("logger"); err == nil {
			_ = exec.Command(path, "-t", l.tag, "-p", "daemon."+level, "--", message).Run()
		}
	}
}

// muatEnvTelegram membaca TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID dari
// environment proses, lalu dari berkas env yang sama dengan yang dibaca
// skrip shell (/root/.atcell-watchdog.env secara default). Berkas dibaca
// langsung, bukan dieksekusi dan bukan menimpa environment proses; hanya
// baris KEY=VALUE polos yang didukung, sama seperti pemakaian token di
// kedua skrip shell.
func muatEnvTelegram(envFile string) (token, chatID string) {
	token = os.Getenv("TELEGRAM_BOT_TOKEN")
	chatID = os.Getenv("TELEGRAM_CHAT_ID")
	if token != "" && chatID != "" {
		return token, chatID
	}
	f, err := os.Open(envFile)
	if err != nil {
		return token, chatID
	}
	defer f.Close()
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		value = strings.TrimSpace(value)
		value = strings.Trim(value, `"'`)
		switch strings.TrimSpace(key) {
		case "TELEGRAM_BOT_TOKEN":
			if token == "" {
				token = value
			}
		case "TELEGRAM_CHAT_ID":
			if chatID == "" {
				chatID = value
			}
		}
	}
	return token, chatID
}

// notifyTelegram mengirim satu pesan Telegram. Token hanya hidup di
// memori dan di URL request dalam proses ini: tidak pernah ke argv, tidak
// pernah ke berkas, tidak pernah ke log. Kegagalan pengiriman dicatat
// lewat logger karena notifikasi yang gagal diam-diam adalah mode gagal
// paling berbahaya di komponen ini (operator mengira alerting hidup).
// failureHint adalah kalimat sesudah titik dua pada log kegagalan, dibuat
// berbeda per subcommand persis seperti pesan di skrip shell aslinya.
func notifyTelegram(ctx context.Context, log *lineLogger, envFile, failureHint, text string) {
	token, chatID := muatEnvTelegram(envFile)
	if token == "" || chatID == "" {
		return
	}
	form := url.Values{}
	form.Set("chat_id", chatID)
	form.Set("text", text)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		"https://api.telegram.org/bot"+token+"/sendMessage", strings.NewReader(form.Encode()))
	if err != nil {
		log.catat("warning", failureHint)
		return
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		log.catat("warning", failureHint)
		return
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		log.catat("warning", failureHint)
	}
}
