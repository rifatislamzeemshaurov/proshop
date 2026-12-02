import os

bind = '0.0.0.0:8000'
workers = int(os.environ.get('WEB_WORKERS', '2'))
threads = int(os.environ.get('WEB_THREADS', '4'))
worker_class = 'gthread'
worker_tmp_dir = '/dev/shm'   # heartbeats in memory, not on disk
preload_app = True            # workers share the app's memory
control_socket_disable = True

timeout = 60                  # longer than the slowest Stripe or SES call
graceful_timeout = 25         # ECS stops a task after 30 seconds
keepalive = 75                # longer than the load balancer's 60, so it never reuses a closed connection

# Recycle workers now and then, so a slow leak can never build up.
max_requests = 2000
max_requests_jitter = 300

accesslog = '-'
access_log_format = '%({x-forwarded-for}i)s "%(m)s %(U)s" %(s)s %(B)s %(M)sms'  # no query strings
