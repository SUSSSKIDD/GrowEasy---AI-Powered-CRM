#!/usr/bin/env bash

set -eo pipefail

echo "=========================================="
echo "Initializing LocalStack resources inside Docker..."
echo "=========================================="

CONTAINER_NAME="csv_importer_localstack"
REGION="ap-south-1"

# Helper function to run AWS CLI inside the Docker container with mock credentials
run_aws() {
  docker exec -i \
    -e AWS_ACCESS_KEY_ID=test \
    -e AWS_SECRET_ACCESS_KEY=test \
    -e AWS_DEFAULT_REGION="${REGION}" \
    "${CONTAINER_NAME}" \
    aws --region "${REGION}" --endpoint-url=http://localhost:4566 "$@"
}

# 1. Create S3 Buckets
echo "Creating S3 Buckets..."
run_aws s3 mb s3://csv-importer-raw-uploads || true
run_aws s3 mb s3://csv-importer-results || true

# Apply S3 CORS Configuration to allow browser uploads from localhost:3000
echo "Applying CORS Configurations to S3 Buckets..."
CORS_CONFIG='{"CORSRules":[{"AllowedHeaders":["*"],"AllowedMethods":["GET","PUT","POST","HEAD"],"AllowedOrigins":["*"],"ExposeHeaders":["ETag"]}]}'
run_aws s3api put-bucket-cors --bucket csv-importer-raw-uploads --cors-configuration "${CORS_CONFIG}"
run_aws s3api put-bucket-cors --bucket csv-importer-results --cors-configuration "${CORS_CONFIG}"

# 2. Create SQS Dead Letter Queue
echo "Creating SQS DLQ..."
DLQ_URL=$(run_aws sqs create-queue \
  --queue-name csv-batch-dlq \
  --query "QueueUrl" \
  --output text | tr -d '\r')

DLQ_ARN=$(run_aws sqs get-queue-attributes \
  --queue-url "${DLQ_URL}" \
  --attribute-names QueueArn \
  --query "Attributes.QueueArn" \
  --output text | tr -d '\r')

echo "DLQ Created: ${DLQ_URL} (ARN: ${DLQ_ARN})"

# 3. Create Main SQS Queue with Redrive Policy redirection to DLQ
echo "Creating SQS Main Queue..."
# Write the RedrivePolicy JSON directly to a file inside the container to avoid quote-stripping issues
echo "{\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"${DLQ_ARN}\\\",\\\"maxReceiveCount\\\":3}\"}" | \
  docker exec -i "${CONTAINER_NAME}" tee /tmp/sqs-attributes.json > /dev/null

# Call create-queue referencing the container file
run_aws sqs create-queue \
  --queue-name csv-batch-queue \
  --attributes file:///tmp/sqs-attributes.json

echo "SQS Main Queue created."

# 4. Create DynamoDB Table
echo "Creating DynamoDB Table..."
run_aws dynamodb create-table \
  --table-name csv-importer-jobs \
  --attribute-definitions \
      AttributeName=PK,AttributeType=S \
      AttributeName=SK,AttributeType=S \
  --key-schema \
      AttributeName=PK,KeyType=HASH \
      AttributeName=SK,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST

echo "DynamoDB table 'csv-importer-jobs' created."
echo "=========================================="
echo "LocalStack resources initialized successfully! 🎉"
echo "=========================================="
